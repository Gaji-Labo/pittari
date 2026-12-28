import { test } from "vitest";
import assert from "node:assert/strict";
import { median } from "../../plugin/src/compare/median.ts";

test("並び順によらず、大きさの順で真ん中の値を返す", () => {
	assert.equal(median([9, 1, 100, 5, 20]), 9);
	assert.equal(median([100, 20, 9, 5, 1]), 9);
});
