import { measureBoxSide } from "./box-side.ts";
import { measureTextLine } from "./text-line.ts";
import { type Image, type Measurement, type Rect, type Side, SIDES } from "./types.ts";

export const SEARCH_RANGE_CSS_PX = 8;

/** 位置は比較対象の左上を原点とする CSS px */
export type ImageElement = {
	name: string;
	box: Rect;
	paintedSides: readonly Side[];
	maxCornerRadius: number;
	/** 祖先の要素に切り取られずに見える範囲。切り取る祖先が無ければ null */
	clip: Rect | null;
	textLines: Rect[];
};

export function measureByImage(elements: ImageElement[], design: Image, actual: Image, scale: number): Measurement[] {
	const source = { design, actual, scale, searchRangeImagePx: SEARCH_RANGE_CSS_PX * scale };
	return elements.flatMap((element) => [
		...SIDES.map((side): Measurement => ({ name: element.name, kind: "box", side, ...measureBoxSide(element, side, source) })),
		...element.textLines.flatMap((line) => {
			const results = measureTextLine(line, element.clip, source);
			return SIDES.map((side): Measurement => ({ name: element.name, kind: "text", side, ...results[side] }));
		}),
	]);
}
