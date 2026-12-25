import type { PageElement } from "../../plugin/src/capture/collect-elements.ts";
import { type FigmaNode, placedNodes } from "../../plugin/src/compare/figma.ts";
import { type Measurement, type Rect, type Side, SIDES, type Verdict } from "../../plugin/src/compare/types.ts";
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
export type Report = { name: string; kind: Kind; side: Side | null; edge: EdgeLine | null; offset: number | null; label: string };

export type Outcome = { verdict: Verdict | "error"; pixelRatio: number | null; reports: Report[]; error?: string };

export type Score = {
	verdict: Verdict | "error";
	verdictCorrect: boolean;
	found: number;
	planted: number;
	missed: string[];
	extra: Report[];
	pixelRatio: number | null;
	error?: string;
};

/** 旧版は文字の辺を、DOM の文字の範囲ではなく字が描かれた範囲で出すので、字の余白（「カート」の右側で 2.5px）の分だけ広げる */
const SAME_EDGE_MARGIN_CSS_PX: Record<Kind, number> = { box: 1, text: 3 };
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
			return [{ name: m.name, kind: m.kind, side: null, edge: null, offset: null, label: describeReport(m.kind, m.name, null, null, problem) }];
		}
		const found = rectOf(m);
		const offset = m.status === "measured" ? m.offset : null;
		const edge = found && edgeLine(found.rect, m.side, found.placedIn === "actual" ? (offset ?? 0) : 0);
		return [{ name: m.name, kind: m.kind, side: m.side, edge, offset, label: describeReport(m.kind, m.name, m.side, offset) }];
	});
}

export function newByImage(actualElements: PageElement[], measurements: Measurement[], tolerance: number): Report[] {
	const textLineOf = textLineFinder(actualElements, measurements);
	return fromNewMeasurements(measurements, tolerance, (m) => {
		const rect = m.kind === "text" ? textLineOf(m) : actualElements.find((e) => e.name === m.name)?.box;
		return rect ? { rect, placedIn: "actual" } : null;
	});
}

/** 新版は、要素の文字を上の行から順に、1 行につき 4 辺ずつ出す */
function textLineFinder(elements: PageElement[], measurements: Measurement[]): (m: Measurement) => Rect | undefined {
	const lines = new Map<Measurement, Rect | undefined>();
	for (const { name, textLines } of elements) {
		const ofElement = measurements.filter((m) => m.name === name && m.kind === "text");
		for (const [i, m] of ofElement.entries()) lines.set(m, textLines[Math.floor(i / SIDES.length)]);
	}
	return (m) => lines.get(m);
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
			name: edge.elements[0] ?? "",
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
			return [{ name: node.name, kind: "box", side: null, edge: null, offset: null, label: describeReport("box", node.name, null, null, result.status) }];
		}
		const offsets: Record<Side, number> = { left: delta.x, right: delta.x + delta.width, top: delta.y, bottom: delta.y + delta.height };
		return (Object.entries(offsets) as [Side, number][])
			.filter(([, offset]) => !isWithin(offset, tolerance))
			.map(([side, offset]) => ({ name: node.name, kind: "box", side, edge: edgeLine(node, side, 0), offset, label: describeReport("box", node.name, side, offset) }));
	});
}

/** 複数行の文字は、旧版が全部の行をまとめた範囲で、新版が 1 行ずつ報告するので、どちらの位置の報告も正解とする */
type Truth = { kind: Kind | null; side: Side; offset: number; edges: EdgeLine[]; label: string };

export function truths(planted: PlantedShift[], method: Method, designElements: PageElement[]): Truth[] {
	return planted.flatMap(({ element: name, kinds, side, offset }): Truth[] => {
		const element = designElements.find((e) => e.name === name);
		if (!element) throw new Error(`正解の要素 ${name} がデザイン版のページに無い`);
		const amount = `${offset > 0 ? "+" : ""}${offset}px`;
		if (method === "figma") return [{ kind: null, side, offset, edges: [edgeLine(element.box, side, 0)], label: `${name} ${SIDE_NAMES[side]} ${amount}` }];
		return kinds.map((kind) => {
			const whole = kind === "text" ? union(element.textLines) : element.box;
			if (!whole) throw new Error(`正解の要素 ${name} に文字が無い`);
			const rects = kind === "text" ? [whole, ...element.textLines] : [whole];
			return { kind, side, offset, edges: rects.map((rect) => edgeLine(rect, side, 0)), label: `${name} ${KIND_NAMES[kind]} ${SIDE_NAMES[side]} ${amount}` };
		});
	});
}

function overlaps([a1, a2]: [number, number], [b1, b2]: [number, number]): boolean {
	return Math.min(a2, b2) > Math.max(a1, b1);
}

function hits(truth: Truth, { kind, side, edge, offset }: Report): boolean {
	if (side !== truth.side || (truth.kind !== null && kind !== truth.kind) || edge === null || offset === null) return false;
	const margin = SAME_EDGE_MARGIN_CSS_PX[truth.kind ?? "box"];
	return (
		Math.abs(offset - truth.offset) <= SAME_OFFSET_MARGIN_CSS_PX &&
		truth.edges.some(({ position, along }) => Math.abs(edge.position - position) <= margin && overlaps(edge.along, along))
	);
}

/** 旧版は位置と範囲が同じ辺を 1 本にまとめ、新版は要素ごとに報告するので、位置・範囲・量が同じ報告は 1 件に数える */
function distinctReports(reports: Report[]): Report[] {
	const half = (value: number) => Math.round(value * 2) / 2;
	const keyOf = ({ kind, side, edge, offset, label }: Report) =>
		edge ? [kind, side, half(edge.position), ...edge.along.map(half), offset === null ? "not-found" : half(offset)].join("|") : label;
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
		extra,
		pixelRatio: outcome.pixelRatio,
		...(outcome.error ? { error: outcome.error } : {}),
	};
}

function positionInActual(edge: EdgeLine, offset: number | null): number {
	return edge.position + (offset ?? 0);
}

function isSamePlace(a: Report, b: Report): boolean {
	if (a.kind !== b.kind || a.side !== b.side) return false;
	if (!a.edge || !b.edge) return a.edge === b.edge && a.name === b.name;
	const distance = Math.abs(positionInActual(a.edge, a.offset) - positionInActual(b.edge, b.offset));
	return distance <= SAME_EDGE_MARGIN_CSS_PX[a.kind] && overlaps(a.edge.along, b.edge.along);
}

/** worse が better より劣るところ。見本の正解に照らして判断する */
export function shortfalls(worse: Score, better: Score): string[] {
	const found: string[] = [];
	if (better.verdictCorrect && !worse.verdictCorrect) found.push(`合否を誤る（${worse.verdict}）`);
	for (const line of worse.missed) if (!better.missed.includes(line)) found.push(`相手が見つけたずれを見落とす（${line}）`);
	for (const report of worse.extra) if (!better.extra.some((other) => isSamePlace(report, other))) found.push(`相手に無い誤った報告を出す（${report.label}）`);
	return found;
}
