import type { PageElement } from "../../plugin/src/capture/collect-elements.ts";
import { type FigmaNode, placedNodes } from "../../plugin/src/compare/figma.ts";
import type { Measurement, Rect, Side, Verdict } from "../../plugin/src/compare/types.ts";
import { isWithin } from "../../plugin/src/compare/verdict.ts";
import { SIDE_NAMES } from "../../plugin/src/report/text.ts";
import type { PlantedShift } from "./examples.ts";
import type { SamplePage } from "./server.ts";

export type Method = "image" | "figma";
type Kind = "box" | "text";

export type CompareCase = SamplePage & {
	title: string;
	figma: FigmaNode | null;
	verdicts: { image: Verdict; figma: Verdict | null };
	planted: PlantedShift[];
};

/** position はデザイン版での辺の位置、along は辺に沿う範囲（比較対象の左上を原点とする CSS px） */
type EdgeLine = { position: number; along: [number, number] };

/** 新旧の出力を揃えた形。offset が null なのは、デザインに対応する辺が見つからないとき */
export type Report = { kind: Kind; side: Side | null; edge: EdgeLine | null; offset: number | null; label: string };

export type Outcome = { verdict: Verdict | "error"; pixelRatio: number | null; reports: Report[]; error?: string };

export type Score = {
	verdict: Verdict | "error";
	verdictCorrect: boolean;
	found: number;
	planted: number;
	missed: string[];
	extra: string[];
	pixelRatio: number | null;
	error?: string;
};

/** 今の版は文字の辺を、DOM の文字の範囲から 1px 外に広げて出す */
const SAME_EDGE_MARGIN_CSS_PX: Record<Kind, number> = { box: 1, text: 2 };
const SAME_OFFSET_MARGIN_CSS_PX = 0.5;

const KIND_NAMES: Record<Kind, string> = { box: "箱", text: "文字" };

const isVertical = (side: Side) => side === "left" || side === "right";

function edgeLine(rect: Rect, side: Side, offset: number): EdgeLine {
	const along: [number, number] = isVertical(side) ? [rect.y, rect.y + rect.height] : [rect.x, rect.x + rect.width];
	const position = { left: rect.x, right: rect.x + rect.width, top: rect.y, bottom: rect.y + rect.height }[side];
	return { position: position - offset, along };
}

export function union(rects: Rect[]): Rect | null {
	if (rects.length === 0) return null;
	const left = Math.min(...rects.map((r) => r.x));
	const top = Math.min(...rects.map((r) => r.y));
	const right = Math.max(...rects.map((r) => r.x + r.width));
	const bottom = Math.max(...rects.map((r) => r.y + r.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

function describeReport(kind: Kind, name: string, side: Side | null, offset: number | null, problem?: string): string {
	const sideText = side ? SIDE_NAMES[side] : "";
	const amount = offset === null ? "デザインに見つからない" : `${offset > 0 ? "+" : ""}${Math.round(offset * 100) / 100}px`;
	return `${name} ${KIND_NAMES[kind]} ${sideText} ${problem ?? amount}`.replace(/\s+/g, " ").trim();
}

/** rectOf は、報告の辺がある箱と、その箱がデザイン版と実装版のどちらの位置かを返す */
function fromNewMeasurements(measurements: Measurement[], tolerance: number, rectOf: (m: Measurement) => { rect: Rect; placedIn: "design" | "actual" } | null): Report[] {
	return measurements.flatMap((m): Report[] => {
		if (m.status === "unmeasurable") return [];
		if (m.status === "measured" && isWithin(m.offset, tolerance)) return [];
		if (m.status === "no-match" || m.status === "ambiguous") {
			const problem = m.status === "no-match" ? "対応する要素が無い" : "対応する要素を絞れない";
			return [{ kind: m.kind, side: null, edge: null, offset: null, label: describeReport(m.kind, m.name, null, null, problem) }];
		}
		const found = rectOf(m);
		const offset = m.status === "measured" ? m.offset : null;
		const edge = found && edgeLine(found.rect, m.side, found.placedIn === "actual" ? (offset ?? 0) : 0);
		return [{ kind: m.kind, side: m.side, edge, offset, label: describeReport(m.kind, m.name, m.side, offset) }];
	});
}

export function newByImage(actualElements: PageElement[], measurements: Measurement[], tolerance: number): Report[] {
	return fromNewMeasurements(measurements, tolerance, (m) => {
		const element = actualElements.find((e) => e.name === m.name);
		if (!element) return null;
		const rect = m.kind === "text" ? union(element.textLines) : element.box;
		return rect && { rect, placedIn: "actual" };
	});
}

export function newByFigma(figma: FigmaNode, measurements: Measurement[], tolerance: number): Report[] {
	const nodes = placedNodes(figma);
	return fromNewMeasurements(measurements, tolerance, (m) => {
		const node = nodes.find((n) => n.name === m.name);
		return node ? { rect: node, placedIn: "design" } : null;
	});
}

type OldEdge = { side: Side; kind: Kind; positionCssPx: number; rangeCssPx: [number, number]; elements: string[]; status: string; delta: number | null };
type OldLayout = { node: Rect & { name: string }; status: string; element: string | null; delta: { x: number; y: number; width: number; height: number } | null };

export function oldEdgeReports(edges: OldEdge[]): Report[] {
	return edges
		.filter((edge) => edge.status === "ずれ")
		.map((edge) => ({
			kind: edge.kind,
			side: edge.side,
			edge: { position: edge.positionCssPx - (edge.delta ?? 0), along: edge.rangeCssPx },
			offset: edge.delta,
			label: describeReport(edge.kind, edge.elements[0] ?? "", edge.side, edge.delta),
		}));
}

export function oldLayoutReports(results: OldLayout[], tolerance: number): Report[] {
	return results.flatMap((result): Report[] => {
		if (result.status === "OK") return [];
		const { node, delta } = result;
		if (delta === null || result.status !== "ずれ") {
			return [{ kind: "box", side: null, edge: null, offset: null, label: describeReport("box", node.name, null, null, result.status) }];
		}
		const offsets: Record<Side, number> = { left: delta.x, right: delta.x + delta.width, top: delta.y, bottom: delta.y + delta.height };
		return (Object.entries(offsets) as [Side, number][])
			.filter(([, offset]) => !isWithin(offset, tolerance))
			.map(([side, offset]) => ({ kind: "box", side, edge: edgeLine(node, side, 0), offset, label: describeReport("box", node.name, side, offset) }));
	});
}

type Truth = { kind: Kind | null; side: Side; offset: number; edge: EdgeLine; label: string };

export function truths(planted: PlantedShift[], method: Method, designElements: PageElement[]): Truth[] {
	return planted.flatMap(({ element: name, kinds, side, offset }): Truth[] => {
		const element = designElements.find((e) => e.name === name);
		if (!element) throw new Error(`正解の要素 ${name} がデザイン版のページに無い`);
		const amount = `${offset > 0 ? "+" : ""}${offset}px`;
		if (method === "figma") return [{ kind: null, side, offset, edge: edgeLine(element.box, side, 0), label: `${name} ${SIDE_NAMES[side]} ${amount}` }];
		return kinds.map((kind) => {
			const rect = kind === "text" ? union(element.textLines) : element.box;
			if (!rect) throw new Error(`正解の要素 ${name} に文字が無い`);
			return { kind, side, offset, edge: edgeLine(rect, side, 0), label: `${name} ${KIND_NAMES[kind]} ${SIDE_NAMES[side]} ${amount}` };
		});
	});
}

function overlaps([a1, a2]: [number, number], [b1, b2]: [number, number]): boolean {
	return Math.min(a2, b2) > Math.max(a1, b1);
}

function hits(truth: Truth, report: Report): boolean {
	return (
		report.side === truth.side &&
		(truth.kind === null || report.kind === truth.kind) &&
		report.edge !== null &&
		Math.abs(report.edge.position - truth.edge.position) <= SAME_EDGE_MARGIN_CSS_PX[truth.kind ?? "box"] &&
		overlaps(report.edge.along, truth.edge.along) &&
		report.offset !== null &&
		Math.abs(report.offset - truth.offset) <= SAME_OFFSET_MARGIN_CSS_PX
	);
}

/** 今の版は同じ位置の辺を 1 本にまとめ、新しい版は要素ごとに報告するので、同じ位置・同じ量の報告は 1 件に数える */
function distinctReports(reports: Report[]): Report[] {
	const half = (value: number) => Math.round(value * 2) / 2;
	const keyOf = (r: Report) => (r.edge && r.side && r.offset !== null ? `${r.kind}|${r.side}|${half(r.edge.position)}|${half(r.offset)}` : r.label);
	return [...new Map(reports.map((r) => [keyOf(r), r])).values()];
}

export function score(outcome: Outcome, expected: Truth[], verdict: Verdict): Score {
	const missed = expected.filter((truth) => !outcome.reports.some((report) => hits(truth, report)));
	const extra = distinctReports(outcome.reports.filter((report) => !expected.some((truth) => hits(truth, report))));
	return {
		verdict: outcome.verdict,
		verdictCorrect: outcome.verdict === verdict,
		found: expected.length - missed.length,
		planted: expected.length,
		missed: missed.map((truth) => truth.label),
		extra: extra.map((report) => report.label),
		pixelRatio: outcome.pixelRatio,
		...(outcome.error ? { error: outcome.error } : {}),
	};
}

/** worse が better より劣るところ。見本の正解に照らして判断する */
export function shortfalls(worse: Score, better: Score): string[] {
	const found: string[] = [];
	if (better.verdictCorrect && !worse.verdictCorrect) found.push(`合否を誤る（${worse.verdict}）`);
	if (worse.found < better.found) found.push(`見つけたずれが少ない（${worse.found} 件 / ${better.found} 件）`);
	if (worse.extra.length > better.extra.length) found.push(`正解に無い報告が多い（${worse.extra.length} 件 / ${better.extra.length} 件）`);
	return found;
}
