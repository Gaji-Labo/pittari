import type { Image } from "./types.ts";

export type Color = readonly [number, number, number];

/** RGB の差の合計がこの値以下なら、同じ色とみなす */
export const SAME_COLOR = 12;

/** 半透明の画素は、白の上に重ねた色にする */
export function colorAt(image: Image, x: number, y: number): Color {
	const i = (y * image.width + x) * 4;
	const alpha = image.data[i + 3]! / 255;
	const blend = (value: number) => value * alpha + 255 * (1 - alpha);
	return [blend(image.data[i]!), blend(image.data[i + 1]!), blend(image.data[i + 2]!)];
}

export function colorDistance(a: Color, b: Color): number {
	return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}
