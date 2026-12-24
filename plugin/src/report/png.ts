import { PNG } from "pngjs";
import type { Image } from "../compare/types.ts";
import type { PixelDifference } from "../compare/pixels.ts";

const GAP = 8;
const GAP_COLOR = [136, 136, 136, 255];
const DIFFERENT_COLOR = [230, 0, 60, 255];
const FADED_ACTUAL_OPACITY = 0.25;

export function decodePng(buffer: Buffer): Image {
	const { width, height, data } = PNG.sync.read(buffer);
	return { width, height, data };
}

export function encodePng(image: Image): Buffer {
	const png = new PNG({ width: image.width, height: image.height });
	png.data.set(image.data);
	return PNG.sync.write(png);
}

export function drawDifference(actual: Image, { width, height, different }: PixelDifference["map"]): Image {
	const data = new Uint8Array(width * height * 4).fill(255);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const to = (y * width + x) * 4;
			if (different[y * width + x]) {
				data.set(DIFFERENT_COLOR, to);
			} else if (x < actual.width && y < actual.height) {
				const from = (y * actual.width + x) * 4;
				for (let channel = 0; channel < 3; channel++) data[to + channel] = 255 - (255 - actual.data[from + channel]!) * FADED_ACTUAL_OPACITY;
			}
		}
	}
	return { width, height, data };
}

export function joinHorizontally(images: Image[]): Image {
	const width = images.reduce((sum, image) => sum + image.width, 0) + GAP * (images.length - 1);
	const height = Math.max(...images.map((image) => image.height));
	const data = new Uint8Array(width * height * 4);
	for (let i = 0; i < data.length; i += 4) data.set(GAP_COLOR, i);
	let left = 0;
	for (const image of images) {
		for (let y = 0; y < image.height; y++) {
			data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), (y * width + left) * 4);
		}
		left += image.width + GAP;
	}
	return { width, height, data };
}
