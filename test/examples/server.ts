import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Sample } from "./examples.ts";

export type SamplePage = Pick<Sample, "id" | "html" | "design" | "cssAddedForActual">;

export function pageHtml(page: SamplePage, version: "design" | "actual"): string {
	const style = version === "design" ? page.design : page.design + page.cssAddedForActual;
	return `<!doctype html><html lang="ja"><meta charset="utf-8"><style>body { margin: 0 } ${style}</style>${page.html}</html>`;
}

/** /<見本の id>/design と /<見本の id>/actual で、デザイン版と実装版のページを返す */
export async function startSampleServer(pages: SamplePage[]): Promise<{ origin: string; close: () => void }> {
	const server = createServer((request, response) => {
		const [, id, version] = (request.url ?? "").split("/");
		const page = pages.find((p) => p.id === id);
		if (!page) {
			response.writeHead(404).end();
			return;
		}
		response.setHeader("content-type", "text/html; charset=utf-8");
		response.end(pageHtml(page, version === "design" ? "design" : "actual"));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
