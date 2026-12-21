import { chromium } from "playwright-core";
import { createDestinationPolicy, startBlockingProxy } from "../../scripts/modules/network.mjs";
import type { Image } from "../compare/types.ts";
import { decodePng } from "../report/png.ts";
import { type CollectedPage, collectElements } from "./collect-elements.ts";

export type CaptureOptions = {
	url: string;
	selector: string;
	viewport: { width: number; height: number };
	scale: number;
	allowDomains?: string[];
	allowOrigins?: string[];
};

export type Capture = { image: Image; elements: CollectedPage["elements"] };

const VISIBLE_TIMEOUT = 10_000;
const SETTLE_TIME = 300;

/** 同じ Chrome とプロキシサーバーで、続けて何枚も撮る */
export async function withCapture<T>(
	options: Pick<CaptureOptions, "url" | "allowDomains" | "allowOrigins">,
	use: (capture: (page: Omit<CaptureOptions, "allowDomains" | "allowOrigins">) => Promise<Capture>) => Promise<T>,
): Promise<T> {
	const policy = createDestinationPolicy(options.url, options.allowDomains ?? [], options.allowOrigins ?? []);
	const proxy = await startBlockingProxy(policy);
	try {
		const browser = await chromium.launch({
			channel: "chrome",
			chromiumSandbox: true,
			proxy: { server: proxy.server, bypass: policy.proxyBypass },
			// WebRTC の UDP の通信はプロキシサーバーを通らないので、Chrome の起動引数で止める
			args: ["--webrtc-ip-handling-policy=disable_non_proxied_udp"],
		});
		try {
			return await use(async ({ url, selector, viewport, scale }) => {
				const context = await browser.newContext({ viewport, deviceScaleFactor: scale, reducedMotion: "reduce" });
				try {
					const page = await context.newPage();
					const assertOrigin = () => {
						if (new URL(page.url()).origin !== policy.devOrigin) throw new Error(`開発サーバーと別の宛先へ移ったので、撮影をやめました: ${selector}`);
					};
					await page.goto(url, { waitUntil: "networkidle" });
					assertOrigin();
					const target = page.locator(selector).first();
					await target.waitFor({ state: "visible", timeout: VISIBLE_TIMEOUT });
					await target.scrollIntoViewIfNeeded();
					await page.waitForTimeout(SETTLE_TIME);
					const collected = await target.evaluate(collectElements);
					const png = await page.screenshot({ fullPage: true, clip: collected.target });
					assertOrigin();
					return { image: decodePng(png), elements: collected.elements };
				} finally {
					await context.close();
				}
			});
		} finally {
			await browser.close();
		}
	} finally {
		await proxy.close();
	}
}
