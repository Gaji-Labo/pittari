// Chrome を起動するので、サンドボックスの外で実行する
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withCapture } from "../../plugin/src/capture/capture.ts";
import type { PageElement } from "../../plugin/src/capture/collect-elements.ts";
import { type FigmaNode, measureByFigma } from "../../plugin/src/compare/figma.ts";
import { measureByImage } from "../../plugin/src/compare/image.ts";
import { comparePixels } from "../../plugin/src/compare/pixels.ts";
import type { Measurement, Rect, Side, Verdict } from "../../plugin/src/compare/types.ts";
import { isWithin, judge } from "../../plugin/src/compare/verdict.ts";
import { encodePng } from "../../plugin/src/report/png.ts";
import { CARD_STYLE_AS_FIGMA, PAGE_SIZE, type PlantedShift, type Sample, SAMPLES } from "./examples.ts";
import { startSampleServer } from "./server.ts";

const LIMITS = { offset: 1, pixelRatio: 0.02 };
const SCALE = 2;
const SELECTOR = "#section";
const OUTPUT = fileURLToPath(new URL("../../.design-diff/compare-versions/", import.meta.url));
/** 今の版は実行時のカレントディレクトリの .design-diff/ に読み書きするので、リポジトリの .design-diff/ と分ける */
const OLD_PROJECT = `${OUTPUT}old-project/`;
const OLD_SCRIPT = fileURLToPath(new URL("../../plugin/scripts/design-diff.mjs", import.meta.url));
const SAME_ELEMENT_MARGIN_CSS_PX = 4;
const SAME_OFFSET_MARGIN_CSS_PX = 0.5;

type Method = "image" | "figma";
type Version = "old" | "new";

/** 新旧の出力を揃えた形。at はデザイン版での辺の中点（CSS px）。offset が null なのは、デザインに対応する辺が見つからないとき */
type Report = { kind: "box" | "text"; side: Side | null; at: { x: number; y: number } | null; offset: number | null; label: string };

type Outcome = {
	verdict: Verdict | "error";
	pixelRatio: number | null;
	reports: Report[];
	error?: string;
};

type Score = {
	verdict: Verdict | "error";
	verdictCorrect: boolean;
	found: number;
	planted: number;
	missed: string[];
	extra: string[];
	pixelRatio: number | null;
	error?: string;
};

const SIDE_NAMES: Record<Side, string> = { left: "左辺", right: "右辺", top: "上辺", bottom: "下辺" };
const KIND_NAMES = { box: "箱", text: "文字" } as const;

function pointOnSide(rect: Rect, side: Side, offset: number): { x: number; y: number } {
	const middleX = rect.x + rect.width / 2;
	const middleY = rect.y + rect.height / 2;
	switch (side) {
		case "left":
			return { x: rect.x - offset, y: middleY };
		case "right":
			return { x: rect.x + rect.width - offset, y: middleY };
		case "top":
			return { x: middleX, y: rect.y - offset };
		case "bottom":
			return { x: middleX, y: rect.y + rect.height - offset };
	}
}

function union(rects: Rect[]): Rect | null {
	if (rects.length === 0) return null;
	const left = Math.min(...rects.map((r) => r.x));
	const top = Math.min(...rects.map((r) => r.y));
	const right = Math.max(...rects.map((r) => r.x + r.width));
	const bottom = Math.max(...rects.map((r) => r.y + r.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

function describeReport(kind: "box" | "text", name: string, side: Side | null, offset: number | null, problem?: string): string {
	const sideText = side ? SIDE_NAMES[side] : "";
	const amount = offset === null ? "デザインに見つからない" : `${offset > 0 ? "+" : ""}${Math.round(offset * 100) / 100}px`;
	return `${name} ${KIND_NAMES[kind]} ${sideText} ${problem ?? amount}`.replace(/\s+/g, " ").trim();
}

function fromNewMeasurements(measurements: Measurement[], rectOf: (m: Measurement) => Rect | null): Report[] {
	return measurements.flatMap((m): Report[] => {
		if (m.status === "unmeasurable") return [];
		if (m.status === "measured" && isWithin(m.offset, LIMITS.offset)) return [];
		if (m.status === "no-match" || m.status === "ambiguous") {
			const problem = m.status === "no-match" ? "対応する要素が無い" : "対応する要素を絞れない";
			return [{ kind: m.kind, side: null, at: null, offset: null, label: describeReport(m.kind, m.name, null, null, problem) }];
		}
		const rect = rectOf(m);
		const offset = m.status === "measured" ? m.offset : null;
		return [{ kind: m.kind, side: m.side, at: rect && pointOnSide(rect, m.side, offset ?? 0), offset, label: describeReport(m.kind, m.name, m.side, offset) }];
	});
}

function newByImage(elements: PageElement[], measurements: Measurement[]): Report[] {
	return fromNewMeasurements(measurements, (m) => {
		const element = elements.find((e) => e.name === m.name);
		if (!element) return null;
		return m.kind === "text" ? union(element.textLines) : element.box;
	});
}

function placedNodes(node: FigmaNode, parentX = 0, parentY = 0, isRoot = true): (FigmaNode & Rect)[] {
	const placed = { ...node, x: isRoot ? 0 : parentX + node.x, y: isRoot ? 0 : parentY + node.y };
	return [placed, ...node.children.flatMap((child) => placedNodes(child, placed.x, placed.y, false))];
}

function newByFigma(measurements: Measurement[]): Report[] {
	const nodes = placedNodes(CARD_STYLE_AS_FIGMA);
	return fromNewMeasurements(measurements, (m) => nodes.find((n) => n.name === m.name) ?? null);
}

type OldEdge = { side: Side; kind: "box" | "text"; positionCssPx: number; rangeCssPx: [number, number]; elements: string[]; status: string; delta: number | null };
type OldLayout = {
	node: Rect & { name: string };
	status: string;
	element: string | null;
	delta: { x: number; y: number; width: number; height: number } | null;
};

function oldEdgeReports(edges: OldEdge[]): Report[] {
	return edges
		.filter((edge) => edge.status === "ずれ")
		.map((edge) => {
			const along = (edge.rangeCssPx[0] + edge.rangeCssPx[1]) / 2;
			const position = edge.positionCssPx - (edge.delta ?? 0);
			const horizontal = edge.side === "left" || edge.side === "right";
			return {
				kind: edge.kind,
				side: edge.side,
				at: horizontal ? { x: position, y: along } : { x: along, y: position },
				offset: edge.delta,
				label: describeReport(edge.kind, edge.elements[0] ?? "", edge.side, edge.delta),
			};
		});
}

function oldLayoutReports(results: OldLayout[]): Report[] {
	return results.flatMap((result): Report[] => {
		if (result.status === "OK") return [];
		const { node, delta } = result;
		if (delta === null || result.status !== "ずれ") {
			return [{ kind: "box", side: null, at: null, offset: null, label: describeReport("box", node.name, null, null, result.status) }];
		}
		const offsets: Record<Side, number> = { left: delta.x, right: delta.x + delta.width, top: delta.y, bottom: delta.y + delta.height };
		return (Object.entries(offsets) as [Side, number][])
			.filter(([, offset]) => !isWithin(offset, LIMITS.offset))
			.map(([side, offset]) => ({ kind: "box", side, at: pointOnSide(node, side, 0), offset, label: describeReport("box", node.name, side, offset) }));
	});
}

function toMetadataXml(root: FigmaNode): { xml: string; texts: Record<string, string> } {
	const texts: Record<string, string> = {};
	let count = 0;
	const write = (node: FigmaNode, isRoot: boolean): string => {
		const id = `1:${++count}`;
		if (node.text !== undefined) texts[id] = node.text;
		const type = node.text !== undefined ? "text" : "frame";
		const attributes = `id="${id}" name="${node.name}" x="${isRoot ? 0 : node.x}" y="${isRoot ? 0 : node.y}" width="${node.width}" height="${node.height}"`;
		return node.children.length === 0
			? `<${type} ${attributes} />`
			: `<${type} ${attributes}>${node.children.map((child) => write(child, false)).join("")}</${type}>`;
	};
	return { xml: write(root, true), texts };
}

function runOld(origin: string, sample: Sample, designPath: string, method: Method): Promise<Outcome> {
	const out = `${sample.id}-${method}`;
	const resultsDir = `${OLD_PROJECT}.design-diff/${out}/`;
	rmSync(resultsDir, { recursive: true, force: true });
	const args = [
		OLD_SCRIPT,
		"--url",
		`${origin}/${sample.id}/actual`,
		"--selector",
		SELECTOR,
		"--design",
		designPath,
		"--width",
		String(PAGE_SIZE.width),
		"--design-width",
		String(PAGE_SIZE.width),
		"--height",
		String(PAGE_SIZE.height),
		"--out",
		out,
		...(method === "figma" ? ["--metadata", ".design-diff/inputs/card.xml", "--texts", ".design-diff/inputs/texts.json"] : []),
	];
	return new Promise((resolve) => {
		execFile(process.execPath, args, { cwd: OLD_PROJECT }, (_error, _stdout, stderr) => {
			const summaryPath = `${resultsDir}summary.json`;
			if (!existsSync(summaryPath)) {
				resolve({ verdict: "error", pixelRatio: null, reports: [], error: stderr.trim() || "summary.json が書かれなかった" });
				return;
			}
			const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
			const read = (name: string) => JSON.parse(readFileSync(`${resultsDir}${name}`, "utf8")).results;
			const reports = method === "figma" ? oldLayoutReports(read("layout.json")) : oldEdgeReports(read("edges.json"));
			resolve({ verdict: summary.pass ? "pass" : "fail", pixelRatio: summary.diffRatio, reports });
		});
	});
}

function expectedShifts(planted: PlantedShift[], method: Method): { element: Rect; kind: "box" | "text" | null; side: Side; offset: number }[] {
	if (method === "figma") return planted.map(({ element, side, offset }) => ({ element, kind: null, side, offset }));
	return planted.flatMap(({ element, kinds, side, offset }) => kinds.map((kind) => ({ element, kind, side, offset })));
}

function isInside(point: { x: number; y: number }, rect: Rect): boolean {
	return (
		point.x >= rect.x - SAME_ELEMENT_MARGIN_CSS_PX &&
		point.x <= rect.x + rect.width + SAME_ELEMENT_MARGIN_CSS_PX &&
		point.y >= rect.y - SAME_ELEMENT_MARGIN_CSS_PX &&
		point.y <= rect.y + rect.height + SAME_ELEMENT_MARGIN_CSS_PX
	);
}

function score(outcome: Outcome, sample: Sample, method: Method): Score {
	const expected = expectedShifts(sample.planted, method);
	const truthVerdict = (method === "figma" ? sample.byFigma : sample.byImage)!.verdict;
	const hits = (shift: (typeof expected)[number], report: Report) =>
		report.side === shift.side &&
		(shift.kind === null || report.kind === shift.kind) &&
		report.at !== null &&
		isInside(report.at, shift.element) &&
		report.offset !== null &&
		Math.abs(report.offset - shift.offset) <= SAME_OFFSET_MARGIN_CSS_PX;
	const missed = expected.filter((shift) => !outcome.reports.some((report) => hits(shift, report)));
	const extra = outcome.reports.filter((report) => !expected.some((shift) => hits(shift, report)));
	return {
		verdict: outcome.verdict,
		verdictCorrect: outcome.verdict === truthVerdict,
		found: expected.length - missed.length,
		planted: expected.length,
		missed: missed.map((shift) => `${shift.kind ? `${KIND_NAMES[shift.kind]} ` : ""}${SIDE_NAMES[shift.side]} ${shift.offset > 0 ? "+" : ""}${shift.offset}px`),
		extra: extra.map((report) => report.label),
		pixelRatio: outcome.pixelRatio,
		...(outcome.error ? { error: outcome.error } : {}),
	};
}

/** 新しい版が今の版より劣るところ。見本の正解に照らして判断する */
function regressions(old: Score, next: Score): string[] {
	const found: string[] = [];
	if (old.verdictCorrect && !next.verdictCorrect) found.push(`合否: 今の版は正しく ${old.verdict}、新しい版は ${next.verdict}`);
	if (next.found < old.found) found.push(`見つけたずれ: 今の版 ${old.found} 件、新しい版 ${next.found} 件`);
	if (next.extra.length > old.extra.length) found.push(`正解に無い報告: 今の版 ${old.extra.length} 件、新しい版 ${next.extra.length} 件`);
	return found;
}

mkdirSync(`${OLD_PROJECT}.design-diff/inputs/`, { recursive: true });
mkdirSync(`${OUTPUT}design/`, { recursive: true });
const metadata = toMetadataXml(CARD_STYLE_AS_FIGMA);
writeFileSync(`${OLD_PROJECT}.design-diff/inputs/card.xml`, metadata.xml);
writeFileSync(`${OLD_PROJECT}.design-diff/inputs/texts.json`, JSON.stringify(metadata.texts));

type SampleResult = { id: string; title: string; scores: Partial<Record<Method, Record<Version, Score>>> };

const { origin, close } = await startSampleServer();
const newOutcomes = new Map<string, Partial<Record<Method, Outcome>>>();
const results: SampleResult[] = [];
try {
	await withCapture({ url: origin }, async (capture) => {
		for (const sample of SAMPLES) {
			const page = { selector: SELECTOR, viewport: PAGE_SIZE, scale: SCALE };
			const design = await capture({ ...page, url: `${origin}/${sample.id}/design` });
			const actual = await capture({ ...page, url: `${origin}/${sample.id}/actual` });
			writeFileSync(`${OUTPUT}design/${sample.id}.png`, encodePng(design.image));
			const pixelRatio = comparePixels(design.image, actual.image, []).ratio;
			const byImage = measureByImage(actual.elements, design.image, actual.image, SCALE);
			const outcomes: Partial<Record<Method, Outcome>> = {
				image: { verdict: judge(byImage, pixelRatio, LIMITS), pixelRatio, reports: newByImage(actual.elements, byImage) },
			};
			if (sample.byFigma) {
				const byFigma = measureByFigma(CARD_STYLE_AS_FIGMA, actual.elements, LIMITS.offset);
				outcomes.figma = { verdict: judge(byFigma, pixelRatio, LIMITS), pixelRatio, reports: newByFigma(byFigma) };
			}
			newOutcomes.set(sample.id, outcomes);
		}
	});

	// 今の版は自分で Chrome を起動するので、新しい版の Chrome を閉じてから 1 つずつ流す
	for (const sample of SAMPLES) {
		const scores: SampleResult["scores"] = {};
		for (const method of ["image", "figma"] as const) {
			const next = newOutcomes.get(sample.id)?.[method];
			if (!next) continue;
			const old = await runOld(origin, sample, `${OUTPUT}design/${sample.id}.png`, method);
			scores[method] = { old: score(old, sample, method), new: score(next, sample, method) };
		}
		results.push({ id: sample.id, title: sample.title, scores });
	}
} finally {
	close();
}

writeFileSync(`${OUTPUT}results.json`, JSON.stringify(results, null, "\t"));

const METHOD_NAMES: Record<Method, string> = { image: "画像", figma: "Figma" };
const percent = (ratio: number | null) => (ratio === null ? "—" : `${(ratio * 100).toFixed(2)}%`);
let worse = 0;
for (const { title, scores } of results) {
	console.log(`\n■ ${title}`);
	for (const [method, pair] of Object.entries(scores) as [Method, Record<Version, Score>][]) {
		for (const [version, name] of [
			["old", "今の版　"],
			["new", "新しい版"],
		] as const) {
			const s = pair[version];
			const mark = s.verdictCorrect ? "✓" : "✗";
			console.log(
				`  ${METHOD_NAMES[method]} ${name}: ${mark} ${s.verdict}　ずれ ${s.found}/${s.planted} 件　正解に無い報告 ${s.extra.length} 件　画素の差分 ${percent(s.pixelRatio)}`,
			);
			for (const line of s.missed) console.log(`      見落とし: ${line}`);
			for (const line of s.extra) console.log(`      正解に無い報告: ${line}`);
			if (s.error) console.log(`      実行に失敗: ${s.error}`);
		}
		const problems = regressions(pair.old, pair.new);
		worse += problems.length;
		for (const line of problems) console.log(`  ⚠ 新しい版が劣る（${METHOD_NAMES[method]}）: ${line}`);
	}
}
console.log(worse === 0 ? "\n新しい版が今の版より劣る見本はありませんでした。" : `\n新しい版が今の版より劣るところが ${worse} か所あります。`);
console.log(`結果: ${OUTPUT}results.json`);
if (worse > 0) process.exitCode = 1;
