import { describe, test } from "vitest";
import assert from "node:assert/strict";
import type { PageElement } from "../../plugin/src/capture/collect-elements.ts";
import { type Measurement, type Side, SIDES } from "../../plugin/src/compare/types.ts";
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

describe("複数行の文字", () => {
	const LINES = [
		{ x: 100, y: 100, width: 140, height: 14 },
		{ x: 100, y: 124, width: 140, height: 14 },
		{ x: 100, y: 148, width: 70, height: 14 },
	];
	const paragraph = (dx: number, dy: number): PageElement => ({
		...textElement("#p", 100, 140),
		textLines: LINES.map((line) => ({ ...line, x: line.x + dx, y: line.y + dy })),
	});
	const everyLine = (offsets: Record<Side, number>): Measurement[] =>
		LINES.flatMap(() => SIDES.map((side) => ({ name: "#p", kind: "text", status: "measured", side, offset: offsets[side] })));

	test.for([
		{ direction: "右", dx: 3, dy: 0, sides: ["left", "right"] },
		{ direction: "下", dx: 0, dy: 3, sides: ["top", "bottom"] },
	] as const)("$direction へずれた文字を 1 行ずつ報告しても、どの行の報告も誤りと数えない", ({ dx, dy, sides }) => {
		const expected = truths(sides.map((side) => ({ element: "#p", kinds: ["text"], side, offset: 3 })), "image", [paragraph(0, 0)]);
		const reports = newByImage([paragraph(dx, dy)], everyLine({ left: dx, right: dx, top: dy, bottom: dy }), 1);
		const result = score({ verdict: "fail", pixelRatio: 0, reports }, expected, "fail");
		assert.equal(reports.length, 6);
		assert.deepEqual([result.missed, result.extra], [[], []]);
	});

	test("全部の行をまとめた範囲で報告しても、見つけたと数える", () => {
		const expected = truths([{ element: "#p", kinds: ["text"], side: "bottom", offset: 3 }], "image", [paragraph(0, 0)]);
		const reports = oldEdgeReports([oldLeftEdge({ kind: "text", side: "bottom", positionCssPx: 165, rangeCssPx: [101, 239], delta: 3 })]);
		assert.equal(score({ verdict: "fail", pixelRatio: 0, reports }, expected, "fail").found, 1);
	});

	test("1 行だけの誤った報告は、その行の位置で 1 件に数える", () => {
		const measurements = everyLine({ left: 0, right: 0, top: 0, bottom: 0 });
		measurements[1 * SIDES.length + SIDES.indexOf("top")] = { name: "#p", kind: "text", status: "not-found", side: "top" };
		const reports = newByImage([paragraph(0, 0)], measurements, 1);
		assert.deepEqual(reports.map((r) => r.edge?.position), [124]);
	});
});
