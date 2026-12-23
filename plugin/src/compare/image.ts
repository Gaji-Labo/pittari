import { measureBoxSide } from "./box-side.ts";
import { measureTextLine } from "./text-line.ts";
import { type Image, type Measurement, type Rect, type Side, SIDES } from "./types.ts";

/** 同じ縁をデザインの画像から探す範囲（CSS px） */
export const SEARCH_RANGE = 8;

/** 位置は比較対象の左上を原点とする CSS px */
export type ImageElement = {
	name: string;
	box: Rect;
	/** 背景か枠があって、縁が見える辺 */
	paintedSides: readonly Side[];
	/** 角丸の半径。角ごとに違うときは最も大きい値 */
	radius: number;
	/** 祖先の要素に切り取られずに見える範囲。切り取る祖先が無ければ null */
	clip: Rect | null;
	/** 文字の 1 行ごとの範囲 */
	textLines: Rect[];
};

export function measureByImage(elements: ImageElement[], design: Image, actual: Image, scale: number): Measurement[] {
	const source = { design, actual, scale, range: SEARCH_RANGE * scale };
	return elements.flatMap((element) => [
		...SIDES.map((side): Measurement => ({ name: element.name, kind: "box", side, ...measureBoxSide(element, side, source) })),
		...element.textLines.flatMap((line) => {
			const results = measureTextLine(line, element.clip, source);
			return SIDES.map((side): Measurement => ({ name: element.name, kind: "text", side, ...results[side] }));
		}),
	]);
}
