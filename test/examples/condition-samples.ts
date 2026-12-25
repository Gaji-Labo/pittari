import type { Rect } from "../../plugin/src/compare/types.ts";
import { PAGE_SIZE, type PlantedShift } from "./examples.ts";
import { toFigma } from "./random-layouts.ts";
import type { CompareCase } from "./scoring.ts";

type Part = {
	id: string;
	name: string;
	/** 親の左上からの位置 */
	rect: Rect;
	css: string;
	text: string | null;
	children: Part[];
	imageSource?: string;
};

type Move = { axis: "x" | "y"; offset: number };

const part = (id: string, name: string, [x, y, width, height]: [number, number, number, number], css: string, rest: Partial<Part> = {}): Part => ({
	id,
	name,
	rect: { x, y, width, height },
	css,
	text: null,
	children: [],
	...rest,
});

const PHOTO = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140"><rect width="200" height="140" fill="#5b8fc7"/><circle cx="150" cy="36" r="18" fill="#ffd9a0"/><path d="M0 140V96L58 44l44 48 30-26 68 74z" fill="#2f6b3a"/></svg>',
)}`;

/** 幅 147px に 14px の全角文字は 10 字まで入るので、10 字・10 字・5 字の 3 行になる */
const THREE_LINES = "旬の野菜を農家から直接お届けするので鮮度が違います";

type Condition = { id: string; name: string; root: Part; moves: { target: string; by: Move }[] };

const CONDITIONS: Condition[] = [
	{
		id: "multi-line",
		name: "複数行の文字",
		root: part("card", "カード", [40, 40, 320, 200], "background: #fff", {
			children: [part("text", "本文", [24, 30, 147, 72], "font: 14px/24px sans-serif; color: #333", { text: THREE_LINES })],
		}),
		moves: [
			{ target: "text", by: { axis: "x", offset: 3 } },
			{ target: "text", by: { axis: "y", offset: 3 } },
		],
	},
	{
		id: "image",
		name: "画像",
		root: part("card", "カード", [40, 40, 320, 220], "background: #fff", {
			children: [part("photo", "写真", [30, 30, 200, 140], "", { imageSource: PHOTO })],
		}),
		moves: [{ target: "photo", by: { axis: "x", offset: 3 } }],
	},
	{
		id: "shadow",
		name: "影",
		root: part("card", "カード", [60, 60, 240, 140], "background: #fff; border-radius: 12px; box-shadow: 0 4px 12px rgb(0 0 0 / 0.3)", {
			children: [part("text", "見出し", [24, 24, 160, 24], "font: 14px/24px sans-serif; color: #333", { text: "お知らせ" })],
		}),
		moves: [{ target: "card", by: { axis: "y", offset: 3 } }],
	},
	{
		id: "translucent",
		name: "半透明の要素",
		root: part("panel", "パネル", [40, 50, 320, 200], "background: #7fb069", {
			children: [
				part("band", "帯", [20, 120, 200, 50], "background: rgb(0 0 0 / 0.5); padding-left: 20px; font: 14px/50px sans-serif; color: #fff", { text: "季節の特集" }),
			],
		}),
		moves: [{ target: "band", by: { axis: "x", offset: 4 } }],
	},
	{
		id: "gradient",
		name: "グラデーションの上の文字",
		root: part("panel", "パネル", [40, 50, 320, 200], "background: linear-gradient(120deg, #7fb069, #2f6b3a)", {
			children: [part("text", "見出し", [40, 133, 160, 24], "font: 14px/24px sans-serif; color: #fff", { text: "季節の特集" })],
		}),
		moves: [{ target: "text", by: { axis: "x", offset: 4 } }],
	},
	{
		id: "nested",
		name: "入れ物の中の入れ物",
		root: part("outer", "外側", [30, 30, 340, 260], "background: #fff", {
			children: [
				part("middle", "中間", [20, 30, 300, 200], "background: #e3ecf7", {
					children: [
						part("inner", "内側", [30, 40, 240, 120], "background: #fff; border-radius: 8px", {
							children: [
								part("button", "ボタン", [40, 40, 130, 40], "background: #1f5fd0; padding-left: 24px; font: 14px/40px sans-serif; color: #fff", { text: "詳しく見る" }),
							],
						}),
					],
				}),
			],
		}),
		moves: [{ target: "middle", by: { axis: "x", offset: 3 } }],
	},
];

const withDescendants = (root: Part): Part[] => [root, ...root.children.flatMap(withDescendants)];

function toCss({ id, rect, css }: Part): string {
	return `#${id} { left: ${rect.x}px; top: ${rect.y}px; width: ${rect.width}px; height: ${rect.height}px; ${css} }`;
}

function toHtml({ id, text, children, imageSource }: Part): string {
	if (imageSource) return `<img id="${id}" src="${imageSource}" alt="">`;
	return `<div id="${id}">${text ?? ""}${children.map(toHtml).join("")}</div>`;
}

function movedBy(rect: Rect, { axis, offset }: Move): Rect {
	return { ...rect, [axis]: rect[axis] + offset };
}

/** 入れ物を動かすと中身も一緒に動くので、中身の辺もずれの正解に入れる */
function plantedBy(target: Part, { axis, offset }: Move): PlantedShift[] {
	const sides = axis === "x" ? (["left", "right"] as const) : (["top", "bottom"] as const);
	return withDescendants(target).flatMap(({ id, css, text, imageSource }) => {
		const kinds: PlantedShift["kinds"] = [...(css.includes("background") || imageSource ? (["box"] as const) : []), ...(text ? (["text"] as const) : [])];
		return sides.map((side) => ({ element: `#${id}`, kinds, side, offset }));
	});
}

function toCase({ id, name, root }: Condition, move: Condition["moves"][number] | null): CompareCase {
	const parts = withDescendants(root);
	const target = move && parts.find((p) => p.id === move.target)!;
	const verdict = move ? "fail" : "pass";
	return {
		id: move ? `${id}-moved-${move.by.axis}` : `${id}-same`,
		title: `${name}: ${move ? `#${move.target} を${move.by.axis === "x" ? "右" : "下"}へ ${move.by.offset}px` : "ずらしていない"}`,
		html: `<section id="section">${toHtml(root)}</section>`,
		design: [
			`#section { position: relative; width: ${PAGE_SIZE.width}px; height: ${PAGE_SIZE.height}px; background: #eef1f4 }`,
			"#section * { position: absolute; box-sizing: border-box; margin: 0 }",
			...parts.map(toCss),
		].join("\n"),
		cssAddedForActual: target ? `\n${toCss({ ...target, rect: movedBy(target.rect, move.by) })}` : "",
		figma: { name: "セクション", x: 0, y: 0, ...PAGE_SIZE, children: [toFigma(root)] },
		verdicts: { image: verdict, figma: verdict },
		planted: target ? plantedBy(target, move.by) : [],
	};
}

export const CONDITION_CASES: CompareCase[] = CONDITIONS.flatMap((condition) => [null, ...condition.moves].map((move) => toCase(condition, move)));
