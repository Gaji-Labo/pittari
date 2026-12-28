import { test } from "vitest";
import assert from "node:assert/strict";
import { colorAt } from "../../plugin/src/compare/color.ts";

test("半透明の画素は、白の上に重ねた色として読む", () => {
	const image = { width: 3, height: 1, data: Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 255, 200, 0, 0, 51]) };
	assert.deepEqual(colorAt(image, 0, 0), [255, 255, 255], "透明");
	assert.deepEqual(colorAt(image, 1, 0), [0, 0, 0], "不透明");
	assert.deepEqual(colorAt(image, 2, 0), [244, 204, 204], "不透明度 20%");
});
