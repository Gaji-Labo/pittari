import { type Color, colorAt, colorDistance, SAME_COLOR } from "./color.ts";
import type { ImageElement } from "./image.ts";
import type { Image, Side } from "./types.ts";

/** range は画像の px */
export type Source = { design: Image; actual: Image; scale: number; range: number };

export type SideResult = { status: "measured"; offset: number } | { status: "not-found" } | { status: "unmeasurable" };

/** この差（CSS px）までなら、切り取る位置と同じ縁とみなす */
const CLIP_TOLERANCE = 0.5;

/** 色の違う要素を同じ要素とみなす位置の差（CSS px） */
const RECOLORED_RANGE = 1;

/** 縁をまたいで隣り合う 2 画素の色 */
type Step = readonly [Color, Color];

/** 縁に垂直な方向の位置 line と、縁に沿った位置 along から、縁をまたぐ 2 画素を読む */
function stepAt(image: Image, vertical: boolean, line: number, along: number): Step | null {
	const [depth, length] = vertical ? [image.width, image.height] : [image.height, image.width];
	if (line < 1 || line >= depth || along < 0 || along >= length) return null;
	const read = (position: number) => (vertical ? colorAt(image, position, along) : colorAt(image, along, position));
	return [read(line - 1), read(line)];
}

function median(values: number[]): number {
	return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

export function measureBoxSide(element: ImageElement, side: Side, { design, actual, scale, range }: Source): SideResult {
	if (!element.paintedSides.includes(side)) return { status: "unmeasurable" };
	const { box, radius } = element;
	const clip = element.clip ?? box;
	const vertical = side === "left" || side === "right";
	const [start, size, alongStart, alongSize] = vertical ? [box.x, box.width, box.y, box.height] : [box.y, box.height, box.x, box.width];
	const [clipStart, clipSize, clipAlongStart, clipAlongSize] = vertical
		? [clip.x, clip.width, clip.y, clip.height]
		: [clip.y, clip.height, clip.x, clip.width];
	const position = side === "left" || side === "top" ? start : start + size;
	if (position < clipStart - CLIP_TOLERANCE || position > clipStart + clipSize + CLIP_TOLERANCE) return { status: "unmeasurable" };
	const line = Math.round(position * scale);
	const from = Math.round(Math.max(alongStart + radius, clipAlongStart) * scale);
	const to = Math.round(Math.min(alongStart + alongSize - radius, clipAlongStart + clipAlongSize) * scale);

	const visible: { along: number; step: Step; contrast: number }[] = [];
	for (let along = from; along < to; along++) {
		const step = stepAt(actual, vertical, line, along);
		const contrast = step ? colorDistance(...step) : 0;
		if (step && contrast > SAME_COLOR) visible.push({ along, step, contrast });
	}
	if (visible.length === 0 || visible.length < (to - from) / 2) return { status: "unmeasurable" };

	const contrast = median(visible.map((v) => v.contrast));
	const difference = (shift: number) =>
		median(
			visible.map(({ along, step }) => {
				const other = stepAt(design, vertical, line + shift, along);
				return other ? colorDistance(step[0], other[0]) + colorDistance(step[1], other[1]) : Infinity;
			}),
		);

	// 縁の無い平らな場所との差は、少なくとも contrast になる。その半分以下なら、平らな場所より同じ縁に近い
	let best: { shift: number; difference: number } | null = null;
	for (let distance = 0; distance <= range; distance++) {
		for (const shift of distance === 0 ? [0] : [-distance, distance]) {
			const value = difference(shift);
			if (value <= contrast / 2 && (best === null || value < best.difference)) best = { shift, difference: value };
		}
	}
	const shift = best?.shift ?? recoloredShift();
	if (shift === null) return { status: "not-found" };
	return { status: "measured", offset: (line - (line + shift)) / scale };

	// 要素の色だけが違うと、縁の内側の色が合わない。外側の色が同じ縁がほぼ同じ位置にあれば、同じ要素とみなす。
	// 離れた位置では、色の違う別の要素の縁と見分けられないので探さない
	function recoloredShift(): number | null {
		const outer = side === "left" || side === "top" ? 0 : 1;
		for (let distance = 0; distance <= RECOLORED_RANGE * scale; distance++) {
			for (const shift of distance === 0 ? [0] : [-distance, distance]) {
				const matched = visible.filter(({ along, step }) => {
					const other = stepAt(design, vertical, line + shift, along);
					return other && colorDistance(...other) > SAME_COLOR && colorDistance(step[outer], other[outer]) <= SAME_COLOR;
				});
				if (matched.length > visible.length / 2) return shift;
			}
		}
		return null;
	}
}
