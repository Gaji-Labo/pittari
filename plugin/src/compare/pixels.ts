import pixelmatch from "pixelmatch";
import type { Image, Rect } from "./types.ts";

type Area = Rect & { count: number };

export type PixelDifference = {
	/** 比べた画素が 1 つも無ければ null */
	ratio: number | null;
	count: number;
	/** 違う画素の多い順 */
	areas: Area[];
	/** 画素ごとに、違えば 1。寸法は 2 枚の画像の大きいほうに合わせる */
	map: { width: number; height: number; different: Uint8Array };
};

const COLOR_THRESHOLD = 0.1;
const CELL = 16;

/** exclude と areas は画像の px */
export function comparePixels(design: Image, actual: Image, exclude: Rect[]): PixelDifference {
	const width = Math.max(design.width, actual.width);
	const height = Math.max(design.height, actual.height);
	const excluded = new Uint8Array(width * height);
	for (const rect of exclude) {
		for (let y = Math.max(0, Math.floor(rect.y)); y < Math.min(height, Math.ceil(rect.y + rect.height)); y++) {
			for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(width, Math.ceil(rect.x + rect.width)); x++) excluded[y * width + x] = 1;
		}
	}

	const designData = new Uint8Array(width * height * 4).fill(255);
	const actualData = new Uint8Array(width * height * 4).fill(255);
	const different = new Uint8Array(width * height);
	let compared = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * width + x;
			if (excluded[i]) continue;
			compared++;
			const inDesign = x < design.width && y < design.height;
			const inActual = x < actual.width && y < actual.height;
			if (inDesign && inActual) {
				copyPixel(design, x, y, designData, i);
				copyPixel(actual, x, y, actualData, i);
			} else {
				different[i] = 1;
			}
		}
	}

	const mask = new Uint8Array(width * height * 4);
	pixelmatch(designData, actualData, mask, width, height, {
		threshold: COLOR_THRESHOLD,
		diffMask: true,
		diffColor: [255, 0, 0],
		aaColor: [0, 0, 255],
	});
	let count = 0;
	for (let i = 0; i < different.length; i++) {
		if (mask[i * 4] === 255) different[i] = 1;
		count += different[i]!;
	}
	return { ratio: compared === 0 ? null : count / compared, count, areas: groupAreas(different, width, height), map: { width, height, different } };
}

function copyPixel(image: Image, x: number, y: number, target: Uint8Array, index: number): void {
	const from = (y * image.width + x) * 4;
	target.set(image.data.subarray(from, from + 4), index * 4);
}

/** 違う画素を CELL 四方の升目で数え、隣り合う升目を 1 つの場所にまとめる。範囲は升目ではなく、違う画素に合わせる */
function groupAreas(different: Uint8Array, width: number, height: number): Area[] {
	const columns = Math.ceil(width / CELL);
	const cells = new Map<number, Cell>();
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!different[y * width + x]) continue;
			const key = Math.floor(y / CELL) * columns + Math.floor(x / CELL);
			const cell = cells.get(key);
			if (cell) merge(cell, { left: x, right: x + 1, top: y, bottom: y + 1, count: 1 });
			else cells.set(key, { left: x, right: x + 1, top: y, bottom: y + 1, count: 1 });
		}
	}

	const areas: Area[] = [];
	for (const [start, area] of cells) {
		cells.delete(start);
		const queue = [start];
		for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
			const column = key % columns;
			for (const dy of [-1, 0, 1]) {
				for (const dx of [-1, 0, 1]) {
					if (column + dx < 0 || column + dx >= columns) continue;
					const next = key + dy * columns + dx;
					const cell = cells.get(next);
					if (!cell) continue;
					cells.delete(next);
					merge(area, cell);
					queue.push(next);
				}
			}
		}
		areas.push({ x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top, count: area.count });
	}
	return areas.sort((a, b) => b.count - a.count);
}

type Cell = { left: number; right: number; top: number; bottom: number; count: number };

function merge(into: Cell, other: Cell): void {
	into.left = Math.min(into.left, other.left);
	into.right = Math.max(into.right, other.right);
	into.top = Math.min(into.top, other.top);
	into.bottom = Math.max(into.bottom, other.bottom);
	into.count += other.count;
}
