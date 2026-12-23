// Chrome を起動するので、サンドボックスの外で実行する
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { isDeepStrictEqual } from "node:util";
import { withCapture } from "../../plugin/src/capture/capture.ts";
import { measureByFigma } from "../../plugin/src/compare/figma.ts";
import { measureByImage } from "../../plugin/src/compare/image.ts";
import { comparePixels } from "../../plugin/src/compare/pixels.ts";
import type { Measurement } from "../../plugin/src/compare/types.ts";
import { judge } from "../../plugin/src/compare/verdict.ts";
import { drawDifference, encodePng, joinHorizontally } from "../../plugin/src/report/png.ts";
import { describeOffsets, describePixels } from "../../plugin/src/report/text.ts";
import { CARD_STYLE_AS_FIGMA, PAGE_SIZE, SAMPLES } from "./examples.ts";

const LIMITS = { offset: 1, pixelRatio: 0.02 };
const SCALE = 2;
const OUTPUT = new URL("../../.design-diff/samples/", import.meta.url);

type Expected = { verdict: string; offsets: string[] };

function evaluate(measurements: Measurement[], pixelRatio: number | null, expected: Expected) {
	const report = { verdict: judge(measurements, pixelRatio, LIMITS), offsets: describeOffsets(measurements, LIMITS) };
	return {
		expected,
		report,
		asExpected: isDeepStrictEqual(report, expected),
		measured: measurements.filter((m) => m.status === "measured").length,
		unmeasurable: measurements.filter((m) => m.status === "unmeasurable").length,
	};
}

type Evaluation = ReturnType<typeof evaluate>;
type SampleResult = { id: string; title: string; change: string; pixels: string[]; byImage: Evaluation; byFigma: Evaluation | null };

const server = createServer((request, response) => {
	const [, id, version] = (request.url ?? "").split("/");
	const sample = SAMPLES.find((s) => s.id === id);
	if (!sample) {
		response.writeHead(404).end();
		return;
	}
	const style = version === "design" ? sample.design : sample.design + sample.cssAddedForActual;
	response.setHeader("content-type", "text/html; charset=utf-8");
	response.end(`<!doctype html><html lang="ja"><meta charset="utf-8"><style>body { margin: 0 } ${style}</style>${sample.html}</html>`);
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
mkdirSync(OUTPUT, { recursive: true });

const results: SampleResult[] = [];
try {
	await withCapture({ url: origin }, async (capture) => {
		for (const sample of SAMPLES) {
			const page = { selector: "#section", viewport: PAGE_SIZE, scale: SCALE };
			const design = await capture({ ...page, url: `${origin}/${sample.id}/design` });
			const actual = await capture({ ...page, url: `${origin}/${sample.id}/actual` });
			const pixels = comparePixels(design.image, actual.image, []);
			writeFileSync(
				new URL(`${sample.id}.png`, OUTPUT),
				encodePng(joinHorizontally([design.image, actual.image, drawDifference(actual.image, pixels.map)])),
			);

			results.push({
				id: sample.id,
				title: sample.title,
				change: sample.cssAddedForActual,
				pixels: describePixels(pixels, SCALE),
				byImage: evaluate(measureByImage(actual.elements, design.image, actual.image, SCALE), pixels.ratio, sample.byImage),
				byFigma: sample.byFigma && evaluate(measureByFigma(CARD_STYLE_AS_FIGMA, actual.elements, LIMITS.offset), pixels.ratio, sample.byFigma),
			});
		}
	});
} finally {
	server.close();
}

writeFileSync(new URL("results.json", OUTPUT), JSON.stringify(results, null, "\t"));
for (const { title, pixels, byImage, byFigma } of results) {
	console.log(`\n■ ${title}`);
	for (const [method, result] of [["画像", byImage], ["Figma", byFigma]] as const) {
		if (!result) continue;
		console.log(`  ${result.asExpected ? "✓" : "✗ 期待と違う"} ${method}: ${result.report.verdict}（測れた辺 ${result.measured}、測れない辺 ${result.unmeasurable}）`);
		for (const line of result.report.offsets) console.log(`      ${line}`);
	}
	for (const line of pixels) console.log(`    ${line}`);
}
if (results.some(({ byImage, byFigma }) => !byImage.asExpected || byFigma?.asExpected === false)) process.exitCode = 1;
