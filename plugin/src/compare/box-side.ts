import { type Color, colorAt, colorDistance, SAME_COLOR_MAX_DISTANCE } from "./color.ts";
import type { ImageElement } from "./image.ts";
import type { Image, Side } from "./types.ts";

export type Source = { design: Image; actual: Image; scale: number; searchRangeImagePx: number };

export type SideResult = { status: "measured"; offset: number } | { status: "not-found" } | { status: "unmeasurable" };

const CLIP_EDGE_TOLERANCE_CSS_PX = 0.5;

const RECOLORED_SEARCH_RANGE_CSS_PX = 1;

type ColorsAcrossEdge = readonly [Color, Color];

function colorsAcrossEdge(image: Image, vertical: boolean, edge: number, along: number): ColorsAcrossEdge | null {
	const [depth, length] = vertical ? [image.width, image.height] : [image.height, image.width];
	if (edge < 1 || edge >= depth || along < 0 || along >= length) return null;
	const read = (position: number) => (vertical ? colorAt(image, position, along) : colorAt(image, along, position));
	return [read(edge - 1), read(edge)];
}

function median(values: number[]): number {
	return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

export function measureBoxSide(element: ImageElement, side: Side, { design, actual, scale, searchRangeImagePx }: Source): SideResult {
	if (!element.paintedSides.includes(side)) return { status: "unmeasurable" };
	const { box, maxCornerRadius } = element;
	const clip = element.clip ?? box;
	const vertical = side === "left" || side === "right";
	const [start, size, alongStart, alongSize] = vertical ? [box.x, box.width, box.y, box.height] : [box.y, box.height, box.x, box.width];
	const [clipStart, clipSize, clipAlongStart, clipAlongSize] = vertical
		? [clip.x, clip.width, clip.y, clip.height]
		: [clip.y, clip.height, clip.x, clip.width];
	const position = side === "left" || side === "top" ? start : start + size;
	if (position < clipStart - CLIP_EDGE_TOLERANCE_CSS_PX || position > clipStart + clipSize + CLIP_EDGE_TOLERANCE_CSS_PX) return { status: "unmeasurable" };
	const line = Math.round(position * scale);
	const from = Math.round(Math.max(alongStart + maxCornerRadius, clipAlongStart) * scale);
	const to = Math.round(Math.min(alongStart + alongSize - maxCornerRadius, clipAlongStart + clipAlongSize) * scale);

	const visible: { along: number; step: ColorsAcrossEdge; contrast: number }[] = [];
	for (let along = from; along < to; along++) {
		const step = colorsAcrossEdge(actual, vertical, line, along);
		const contrast = step ? colorDistance(...step) : 0;
		if (step && contrast > SAME_COLOR_MAX_DISTANCE) visible.push({ along, step, contrast });
	}
	if (visible.length === 0 || visible.length < (to - from) / 2) return { status: "unmeasurable" };

	const contrast = median(visible.map((v) => v.contrast));
	const difference = (shift: number) =>
		median(
			visible.map(({ along, step }) => {
				const other = colorsAcrossEdge(design, vertical, line + shift, along);
				return other ? colorDistance(step[0], other[0]) + colorDistance(step[1], other[1]) : Infinity;
			}),
		);

	const differenceFromFlatArea = contrast;
	const isCloserToEdgeThanFlatArea = (value: number) => value <= differenceFromFlatArea - value;
	let best: { shift: number; difference: number } | null = null;
	for (let distance = 0; distance <= searchRangeImagePx; distance++) {
		for (const shift of distance === 0 ? [0] : [-distance, distance]) {
			const value = difference(shift);
			if (isCloserToEdgeThanFlatArea(value) && (best === null || value < best.difference)) best = { shift, difference: value };
		}
	}
	const shift = best?.shift ?? recoloredShift();
	if (shift === null) return { status: "not-found" };
	return { status: "measured", offset: (line - (line + shift)) / scale };

	function recoloredShift(): number | null {
		const outer = side === "left" || side === "top" ? 0 : 1;
		for (let distance = 0; distance <= RECOLORED_SEARCH_RANGE_CSS_PX * scale; distance++) {
			for (const shift of distance === 0 ? [0] : [-distance, distance]) {
				const matched = visible.filter(({ along, step }) => {
					const other = colorsAcrossEdge(design, vertical, line + shift, along);
					return other && colorDistance(...other) > SAME_COLOR_MAX_DISTANCE && colorDistance(step[outer], other[outer]) <= SAME_COLOR_MAX_DISTANCE;
				});
				if (matched.length > visible.length / 2) return shift;
			}
		}
		return null;
	}
}
