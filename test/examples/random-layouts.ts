import type { FigmaNode } from "../../plugin/src/compare/figma.ts";
import type { Rect, Side } from "../../plugin/src/compare/types.ts";
import { PAGE_SIZE, type PlantedShift } from "./examples.ts";
import type { CompareCase } from "./scoring.ts";

type Random = { int: (min: number, max: number) => number; pick: <T>(items: readonly T[]) => T; chance: (probability: number) => boolean };

function mulberry32(seed: number): Random {
	let state = seed >>> 0;
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
	return { int, pick: (items) => items[int(0, items.length - 1)]!, chance: (probability) => next() < probability };
}

const SECTION_BACKGROUNDS = ["#eef1f4", "#f7f3ea", "#ffffff"] as const;
const CONTAINER_FILLS = ["#ffffff", "#e3ecf7", "#f4e7dc", "#e5f0e3"] as const;
const LEAF_COLORS = ["#1f5fd0", "#d0451f", "#2f6b3a", "#7a3fb0", "#9a6a00", "#0e7c86", "#444444", "#b0306a"] as const;
const WORDS = ["お知らせ", "詳しく見る", "購入する", "送料無料", "新着", "人気", "会員登録", "ログイン", "カート", "特集", "予約する", "相談する", "資料請求", "お問い合わせ", "検索", "閉じる", "次へ", "戻る"] as const;
const FONT_SIZE_CSS_PX = 14;
const TEXT_PADDING_CSS_PX = 8;
const GAPS_CSS_PX = [1, 2, 3, 4, 6, 10, 16] as const;
const MIN_GAP_CSS_PX = 1;
const OFFSETS_CSS_PX = [2, 3, 4, 5, 6] as const;

type Paint = { kind: "fill"; color: string } | { kind: "border"; color: string; width: number };

export type LayoutBox = {
	id: string;
	name: string;
	/** 親の左上からの位置 */
	rect: Rect;
	paint: Paint;
	radius: number;
	text: string | null;
	children: LayoutBox[];
};

type Change = { type: "move"; axis: "x" | "y"; offset: number } | { type: "resize"; side: "right" | "bottom"; offset: number };

type Shift = Change & { box: LayoutBox };

export type RandomLayout = { seed: number; background: string; boxes: LayoutBox[]; shift: Shift | null };

const textWidth = (text: string) => text.length * FONT_SIZE_CSS_PX + TEXT_PADDING_CSS_PX * 2;

function isApart(a: Rect, b: Rect, gap: number): boolean {
	return a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x || a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y;
}

function isInside(rect: Rect, parent: { width: number; height: number }, inset: number): boolean {
	return rect.x >= inset && rect.y >= inset && rect.x + rect.width <= parent.width - inset && rect.y + rect.height <= parent.height - inset;
}

function fitsAmong(rect: Rect, siblings: Rect[], parent: { width: number; height: number }): boolean {
	return isInside(rect, parent, MIN_GAP_CSS_PX) && siblings.every((sibling) => isApart(rect, sibling, MIN_GAP_CSS_PX));
}

function place(random: Random, size: { width: number; height: number }, parent: { width: number; height: number }, siblings: Rect[]): Rect | null {
	for (let attempt = 0; attempt < 100; attempt++) {
		const gap = random.pick(GAPS_CSS_PX);
		const neighbor = siblings.length > 0 && random.chance(0.6) ? random.pick(siblings) : null;
		const rect = neighbor
			? random.pick([
					{ ...size, x: neighbor.x + neighbor.width + gap, y: neighbor.y + random.int(-8, 8) },
					{ ...size, x: neighbor.x - size.width - gap, y: neighbor.y + random.int(-8, 8) },
					{ ...size, x: neighbor.x + random.int(-8, 8), y: neighbor.y + neighbor.height + gap },
					{ ...size, x: neighbor.x + random.int(-8, 8), y: neighbor.y - size.height - gap },
				])
			: { ...size, x: random.int(gap, parent.width - size.width - gap), y: random.int(gap, parent.height - size.height - gap) };
		if (isInside(rect, parent, gap) && siblings.every((sibling) => isApart(rect, sibling, MIN_GAP_CSS_PX))) return rect;
	}
	return null;
}

function makeLeaf(random: Random, words: string[], nextId: () => number, parent: { width: number; height: number }, siblings: Rect[]): LayoutBox | null {
	const text = words.length > 0 && random.chance(0.6) ? words.splice(random.int(0, words.length - 1), 1)[0]! : null;
	const size = text
		? { width: textWidth(text) + random.int(0, 60), height: random.int(22, 40) }
		: { width: random.int(16, 120), height: random.int(16, 80) };
	const rect = place(random, size, parent, siblings);
	if (!rect) return null;
	const color = random.pick(LEAF_COLORS);
	const paint: Paint = random.chance(0.75) ? { kind: "fill", color } : { kind: "border", color, width: random.int(1, 2) };
	const id = nextId();
	return { id: `e${id}`, name: `要素${id}`, rect, paint, radius: random.chance(0.5) ? 0 : random.int(2, 8), text, children: [] };
}

function makeContainer(random: Random, words: string[], nextId: () => number, parent: { width: number; height: number }, background: string, siblings: Rect[]): LayoutBox | null {
	const rect = place(random, { width: random.int(120, 240), height: random.int(70, 170) }, parent, siblings);
	if (!rect) return null;
	const fills = CONTAINER_FILLS.filter((color) => color !== background);
	const paint: Paint = random.chance(0.75) ? { kind: "fill", color: random.pick(fills) } : { kind: "border", color: "#9aa3ad", width: 1 };
	const id = nextId();
	const children: LayoutBox[] = [];
	const count = random.int(1, 4);
	for (let i = 0; i < count; i++) {
		const child = makeLeaf(random, words, nextId, rect, children.map((c) => c.rect));
		if (child) children.push(child);
	}
	return { id: `e${id}`, name: `要素${id}`, rect, paint, radius: random.chance(0.5) ? 0 : random.int(4, 12), text: null, children };
}

export function shiftedRect({ rect }: LayoutBox, shift: Change): Rect {
	if (shift.type === "move") return shift.axis === "x" ? { ...rect, x: rect.x + shift.offset } : { ...rect, y: rect.y + shift.offset };
	return shift.side === "right" ? { ...rect, width: rect.width + shift.offset } : { ...rect, height: rect.height + shift.offset };
}

function canShift(box: LayoutBox, shift: Change, siblings: LayoutBox[], parent: { width: number; height: number }): boolean {
	const rect = shiftedRect(box, shift);
	if (!fitsAmong(rect, siblings.filter((s) => s !== box).map((s) => s.rect), parent)) return false;
	if (box.text && rect.width < textWidth(box.text)) return false;
	if (rect.height < 16 || rect.width < 16) return false;
	return box.children.every((child) => isInside(child.rect, rect, MIN_GAP_CSS_PX));
}

function chooseShift(random: Random, boxes: LayoutBox[]): Shift | null {
	if (random.chance(0.2)) return null;
	const section = PAGE_SIZE;
	const candidates = [
		...boxes.map((box) => ({ box, siblings: boxes, parent: section })),
		...boxes.flatMap((container) => container.children.map((box) => ({ box, siblings: container.children, parent: container.rect }))),
	];
	for (let attempt = 0; attempt < 50; attempt++) {
		const { box, siblings, parent } = random.pick(candidates);
		const offset = random.pick(OFFSETS_CSS_PX) * random.pick([-1, 1]);
		const isLeaf = box.children.length === 0;
		const shift: Change =
			isLeaf && random.chance(0.6)
				? { type: "move", axis: random.pick(["x", "y"] as const), offset }
				: { type: "resize", side: random.pick(["right", "bottom"] as const), offset };
		if (canShift(box, shift, siblings, parent)) return { ...shift, box };
	}
	return null;
}

export function randomLayout(seed: number): RandomLayout {
	const random = mulberry32(seed);
	const background = random.pick(SECTION_BACKGROUNDS);
	const words = [...WORDS];
	let lastId = 0;
	const nextId = () => ++lastId;
	const boxes: LayoutBox[] = [];
	const count = random.int(2, 6);
	for (let i = 0; i < count; i++) {
		const siblings = boxes.map((b) => b.rect);
		const box = random.chance(0.4) ? makeContainer(random, words, nextId, PAGE_SIZE, background, siblings) : makeLeaf(random, words, nextId, PAGE_SIZE, siblings);
		if (box) boxes.push(box);
	}
	return { seed, background, boxes, shift: chooseShift(random, boxes) };
}

/** 絶対配置の子は親の枠線の内側を基準に置かれるので、親の枠線の太さだけ戻して、Figma のデータと同じ位置にする */
function boxStyle(box: LayoutBox, rect: Rect, parent: LayoutBox | null): string {
	const { paint } = box;
	const paintStyle = paint.kind === "fill" ? `background: ${paint.color}` : `border: ${paint.width}px solid ${paint.color}`;
	const lineHeight = box.rect.height - (paint.kind === "border" ? paint.width * 2 : 0);
	const textStyle = box.text
		? `; padding-left: ${TEXT_PADDING_CSS_PX}px; font: ${FONT_SIZE_CSS_PX}px/${lineHeight}px sans-serif; white-space: nowrap; color: ${paint.kind === "fill" ? "#ffffff" : "#222222"}`
		: "";
	const parentBorder = parent?.paint.kind === "border" ? parent.paint.width : 0;
	return `#${box.id} { left: ${rect.x - parentBorder}px; top: ${rect.y - parentBorder}px; width: ${rect.width}px; height: ${rect.height}px; ${paintStyle}; border-radius: ${box.radius}px${textStyle} }`;
}

function toHtml(box: LayoutBox): string {
	return `<div id="${box.id}">${box.text ?? ""}${box.children.map(toHtml).join("")}</div>`;
}

type FigmaSource = { name: string; rect: Rect; text: string | null; children: FigmaSource[] };

export function toFigma(box: FigmaSource): FigmaNode {
	return { name: box.name, ...box.rect, ...(box.text ? { text: box.text } : {}), children: box.children.map(toFigma) };
}

function planted(shift: Shift): PlantedShift[] {
	const element = `#${shift.box.id}`;
	if (shift.type === "resize") return [{ element, kinds: ["box"], side: shift.side, offset: shift.offset }];
	const kinds: PlantedShift["kinds"] = shift.box.text ? ["box", "text"] : ["box"];
	const sides: Side[] = shift.axis === "x" ? ["left", "right"] : ["top", "bottom"];
	return sides.map((side) => ({ element, kinds, side, offset: shift.offset }));
}

function describeShift(shift: Shift | null): string {
	if (!shift) return "ずらしていない";
	const amount = Math.abs(shift.offset);
	if (shift.type === "move") {
		const direction = shift.axis === "x" ? (shift.offset > 0 ? "右" : "左") : shift.offset > 0 ? "下" : "上";
		return `#${shift.box.id} を${direction}へ ${amount}px`;
	}
	const dimension = shift.side === "right" ? "幅" : "高さ";
	return `#${shift.box.id} の${dimension}を ${amount}px ${shift.offset > 0 ? "広げる" : "狭める"}`;
}

export function toCase(layout: RandomLayout): CompareCase {
	const all = [
		...layout.boxes.map((box) => ({ box, parent: null })),
		...layout.boxes.flatMap((parent) => parent.children.map((box) => ({ box, parent }))),
	];
	const parentOf = (target: LayoutBox) => all.find(({ box }) => box === target)!.parent;
	const design = [
		`#section { position: relative; width: ${PAGE_SIZE.width}px; height: ${PAGE_SIZE.height}px; background: ${layout.background} }`,
		"#section div { position: absolute; box-sizing: border-box; margin: 0 }",
		...all.map(({ box, parent }) => boxStyle(box, box.rect, parent)),
	].join("\n");
	const { shift } = layout;
	const verdict = shift ? "fail" : "pass";
	return {
		id: `random-${layout.seed}`,
		title: `種 ${layout.seed}: ${describeShift(shift)}`,
		html: `<section id="section">${layout.boxes.map(toHtml).join("")}</section>`,
		design,
		cssAddedForActual: shift ? `\n${boxStyle(shift.box, shiftedRect(shift.box, shift), parentOf(shift.box))}` : "",
		figma: { name: "セクション", x: 0, y: 0, ...PAGE_SIZE, children: layout.boxes.map(toFigma) },
		verdicts: { image: verdict, figma: verdict },
		planted: shift ? planted(shift) : [],
	};
}

export function randomCases(seed: number, count: number): CompareCase[] {
	return Array.from({ length: count }, (_, i) => toCase(randomLayout(seed + i)));
}
