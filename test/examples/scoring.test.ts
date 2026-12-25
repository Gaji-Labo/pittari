import { describe, test } from "vitest";
import assert from "node:assert/strict";
import type { PageElement } from "../../plugin/src/capture/collect-elements.ts";
import { newByImage, oldEdgeReports, type Report, type Score, score, shortfalls, truths } from "./scoring.ts";

type OldEdge = Parameters<typeof oldEdgeReports>[0][number];

const scored = (parts: Partial<Score>): Score => ({ verdict: "fail", verdictCorrect: true, found: 0, planted: 0, missed: [], extra: [], pixelRatio: 0, ...parts });
const oldLeftEdge = (parts: Partial<OldEdge>): OldEdge => ({
	side: "left",
	kind: "box",
	positionCssPx: 10,
	rangeCssPx: [0, 20],
	elements: ["div"],
	status: "ずれ",
	delta: null,
	...parts,
});
const extrasOf = (reports: Report[]) => score({ verdict: "fail", pixelRatio: 0, reports }, [], "fail").extra;
const textElement = (name: string, x: number, width: number): PageElement => {
	const box = { x: x - 8, y: 90, width: width + 16, height: 34 };
	return { name, text: "カート", box, paintedSides: [], maxCornerRadius: 0, clip: null, textLines: [{ x, y: 100, width, height: 14 }] };
};

describe("新旧の優劣", () => {
	test("見つけたずれの数が同じでも、相手が見つけたずれを見落としていれば劣る", () => {
		const a = scored({ found: 1, planted: 2, missed: ["#a 箱 左辺 +3px"] });
		const b = scored({ found: 1, planted: 2, missed: ["#b 箱 左辺 +3px"] });
		assert.deepEqual(shortfalls(a, b), ["相手が見つけたずれを見落とす（#a 箱 左辺 +3px）"]);
	});

	test("誤った報告の数が相手より少なくても、相手に無い場所の報告があれば劣る", () => {
		const one = scored({ extra: oldEdgeReports([oldLeftEdge({ positionCssPx: 300 })]) });
		const two = scored({ extra: oldEdgeReports([oldLeftEdge({ positionCssPx: 10 }), oldLeftEdge({ positionCssPx: 100 })]) });
		assert.equal(shortfalls(one, two).length, 1);
	});

	test("同じ辺への誤った報告は、要素の名前とずれの量が違っても、どちらも劣るとしない", () => {
		const old = scored({ extra: oldEdgeReports([oldLeftEdge({ kind: "text", positionCssPx: 101, rangeCssPx: [101, 113], delta: 5 })]) });
		const next = scored({ extra: newByImage([textElement("#e1", 100, 42)], [{ name: "#e1", kind: "text", status: "not-found", side: "left" }], 1) });
		assert.equal(old.extra.length, 1);
		assert.equal(next.extra.length, 1);
		assert.deepEqual(shortfalls(next, old), []);
		assert.deepEqual(shortfalls(old, next), []);
	});
});

describe("正解に無い報告の数え方", () => {
	test("名前が同じでも、位置か範囲が違う「見つからない」辺は別々に数える", () => {
		const edges = [oldLeftEdge({}), oldLeftEdge({ positionCssPx: 100 }), oldLeftEdge({ rangeCssPx: [50, 70] })];
		assert.equal(extrasOf(oldEdgeReports(edges)).length, 3);
	});

	test("位置・範囲・量が同じ辺は、別の要素の報告でも 1 件に数える", () => {
		assert.equal(extrasOf(oldEdgeReports([oldLeftEdge({ elements: ["section"] }), oldLeftEdge({})])).length, 1);
	});
});

test("字の右の余白が 2.5px あっても、旧版が正しく測った文字の右辺を見つけたと数える", () => {
	const expected = truths([{ element: "#e1", kinds: ["text"], side: "right", offset: 3 }], "image", [textElement("#e1", 100, 42)]);
	const reports = oldEdgeReports([oldLeftEdge({ kind: "text", side: "right", positionCssPx: 142 + 3 - 2.5, rangeCssPx: [101, 113], delta: 3 })]);
	const result = score({ verdict: "fail", pixelRatio: 0, reports }, expected, "fail");
	assert.deepEqual([result.found, result.extra.length], [1, 0]);
});
