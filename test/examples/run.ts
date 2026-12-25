// Chrome を起動するので、サンドボックスの外で実行する
import { mkdirSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { withCapture } from "../../plugin/src/capture/capture.ts";
import type { Measurement } from "../../plugin/src/compare/types.ts";
import { judge } from "../../plugin/src/compare/verdict.ts";
import { drawDifference, encodePng, joinHorizontally } from "../../plugin/src/report/png.ts";
import { describeOffsets, describePixels } from "../../plugin/src/report/text.ts";
import { type Expected, SAMPLES } from "./examples.ts";
import { LIMITS, measureSample, SCALE } from "./measure-sample.ts";
import { startSampleServer } from "./server.ts";

const OUTPUT = new URL("../../.design-diff/samples/", import.meta.url);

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

const { origin, close } = await startSampleServer(SAMPLES);
mkdirSync(OUTPUT, { recursive: true });

const results: SampleResult[] = [];
try {
	await withCapture({ url: origin }, async (capture) => {
		for (const sample of SAMPLES) {
			const { design, actual, pixels, byImage, byFigma } = await measureSample(capture, origin, sample);
			writeFileSync(
				new URL(`${sample.id}.png`, OUTPUT),
				encodePng(joinHorizontally([design.image, actual.image, drawDifference(actual.image, pixels.map)])),
			);

			results.push({
				id: sample.id,
				title: sample.title,
				change: sample.cssAddedForActual,
				pixels: describePixels(pixels, SCALE),
				byImage: evaluate(byImage, pixels.ratio, sample.byImage),
				byFigma: sample.byFigma && byFigma && evaluate(byFigma, pixels.ratio, sample.byFigma),
			});
		}
	});
} finally {
	close();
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
