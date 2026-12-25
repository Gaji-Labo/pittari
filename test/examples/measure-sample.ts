import type { withCapture } from "../../plugin/src/capture/capture.ts";
import { type FigmaNode, measureByFigma } from "../../plugin/src/compare/figma.ts";
import { measureByImage } from "../../plugin/src/compare/image.ts";
import { comparePixels } from "../../plugin/src/compare/pixels.ts";
import type { Limits } from "../../plugin/src/compare/verdict.ts";
import { PAGE_SIZE } from "./examples.ts";

export const LIMITS: Limits = { offset: 1, pixelRatio: 0.02 };
export const SCALE = 2;
export const SELECTOR = "#section";

type CapturePage = Parameters<Parameters<typeof withCapture>[1]>[0];

export async function measureSample(capturePage: CapturePage, origin: string, sample: { id: string; figma: FigmaNode | null }) {
	const page = { selector: SELECTOR, viewport: PAGE_SIZE, scale: SCALE };
	const design = await capturePage({ ...page, url: `${origin}/${sample.id}/design` });
	const actual = await capturePage({ ...page, url: `${origin}/${sample.id}/actual` });
	return {
		design,
		actual,
		pixels: comparePixels(design.image, actual.image, []),
		byImage: measureByImage(actual.elements, design.image, actual.image, SCALE),
		byFigma: sample.figma && measureByFigma(sample.figma, actual.elements, LIMITS.offset),
	};
}
