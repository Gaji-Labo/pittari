import { test } from "vitest";
import assert from "node:assert/strict";
import type { Measurement, Side } from "../../plugin/src/compare/types.ts";
import { describeOffsets } from "../../plugin/src/report/text.ts";

const LIMITS = { offset: 1, pixelRatio: 0.02 };
const measured = (side: Side, offset: number): Measurement => ({ name: "#button", kind: "box", status: "measured", side, offset });

test("ずれた向きを、左右の辺は右か左、上下の辺は下か上で書く", () => {
	assert.deepEqual(describeOffsets([measured("left", 3), measured("right", -2.5), measured("top", 4), measured("bottom", -1.234)], LIMITS), [
		"#button: 左辺が右へ 3px、右辺が左へ 2.5px、上辺が下へ 4px、下辺が上へ 1.23px",
	]);
});

test("許容範囲に収まらない要素だけを 1 行ずつ書き、測れなかった辺は書かない", () => {
	const lines = describeOffsets(
		[
			measured("left", 0.5),
			{ name: "#button", kind: "box", status: "unmeasurable", side: "top" },
			{ name: "#title", kind: "text", status: "measured", side: "top", offset: 2 },
			{ name: "#title", kind: "text", status: "not-found", side: "bottom" },
		],
		LIMITS,
	);
	assert.deepEqual(lines, ["#title の文字: 上辺が下へ 2px、下辺がデザインの近くに見つからない"]);
});
