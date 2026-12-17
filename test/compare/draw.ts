import type { Image, Rect } from "../../plugin/src/compare/types.ts";

export type Color = readonly [number, number, number];
/** radius は角丸の半径（CSS px） */
export type Shape = Rect & { color: Color; radius?: number };

export const WHITE: Color = [255, 255, 255];
export const RED: Color = [220, 40, 40];
export const BLUE: Color = [40, 80, 220];
export const GREEN: Color = [30, 160, 70];
export const BLACK: Color = [20, 20, 20];

/** 図形の位置と寸法は CSS px。白い背景に、渡した順に重ねて描く */
export function draw(size: { width: number; height: number }, scale: number, shapes: Shape[]): Image {
	const width = size.width * scale;
	const height = size.height * scale;
	const data = new Uint8Array(width * height * 4).fill(255);
	for (const shape of shapes) {
		for (let y = shape.y * scale; y < (shape.y + shape.height) * scale; y++) {
			for (let x = shape.x * scale; x < (shape.x + shape.width) * scale; x++) {
				if (isInside(shape, (x + 0.5) / scale, (y + 0.5) / scale)) data.set(shape.color, (y * width + x) * 4);
			}
		}
	}
	return { width, height, data };
}

function isInside({ x, y, width, height, radius = 0 }: Shape, px: number, py: number): boolean {
	const dx = Math.max(x + radius - px, px - (x + width - radius), 0);
	const dy = Math.max(y + radius - py, py - (y + height - radius), 0);
	return Math.hypot(dx, dy) <= radius;
}

/** 縦棒 3 本と横棒 1 本で、すき間のある文字列に見立てた図形を描く。外接矩形は渡した範囲と同じ */
export function drawText(range: Rect, color: Color): Shape[] {
	const stem = (x: number) => ({ x, y: range.y, width: 2, height: range.height, color });
	return [
		stem(range.x),
		stem(range.x + 6),
		stem(range.x + range.width - 2),
		{ x: range.x + 6, y: range.y + range.height - 2, width: range.width - 6, height: 2, color },
	];
}

export const move = <T extends Rect>(rect: T, dx: number, dy: number): T => ({ ...rect, x: rect.x + dx, y: rect.y + dy });
