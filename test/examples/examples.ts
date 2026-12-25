import type { FigmaNode } from "../../plugin/src/compare/figma.ts";
import type { Rect, Side, Verdict } from "../../plugin/src/compare/types.ts";

export const PAGE_SIZE = { width: 400, height: 320 };

const CARD_PAGE = `
	<section id="section">
		<div id="card">
			<div id="photo"></div>
			<h2 id="title">季節の野菜セット</h2>
			<p id="text">畑から直接お届けします。</p>
			<a id="button">詳しく見る</a>
		</div>
	</section>`;

// 文字の幅は書体で変わるので、文字を持つ要素にも寸法を書き、Figma のデータと同じ数値にする
const CARD_STYLE = `
	#section { position: relative; width: 400px; height: 320px; background: #eef1f4 }
	#card { position: absolute; left: 40px; top: 30px; width: 320px; height: 260px; background: #fff; border-radius: 12px }
	#card > * { position: absolute; margin: 0 }
	#photo { left: 20px; top: 20px; width: 280px; height: 90px; background: linear-gradient(120deg, #7fb069, #2f6b3a) }
	#title { left: 20px; top: 126px; width: 280px; height: 28px; font: bold 20px/28px sans-serif; color: #222 }
	#text { left: 20px; top: 160px; width: 280px; height: 22px; font: 14px/22px sans-serif; color: #555 }
	#button { left: 20px; top: 200px; width: 120px; height: 40px; border-radius: 8px; background: #1f5fd0; color: #fff; font: bold 14px/40px sans-serif; text-align: center }`;

const FULL_PHOTO_PAGE = '<section id="section"></section>';
const FULL_PHOTO_STYLE = `
	#section { width: 400px; height: 320px; background: radial-gradient(circle at 70% 30%, #ffd9a0, transparent 40%), linear-gradient(160deg, #5b8fc7, #2f6b3a) }`;

const node = (name: string, x: number, y: number, width: number, height: number, rest: Partial<FigmaNode> = {}): FigmaNode => ({
	name,
	x,
	y,
	width,
	height,
	children: [],
	...rest,
});

export const CARD_STYLE_AS_FIGMA = node("セクション", 0, 0, 400, 320, {
	children: [
		node("カード", 40, 30, 320, 260, {
			children: [
				node("写真", 20, 20, 280, 90),
				node("見出し", 20, 126, 280, 28, { text: "季節の野菜セット" }),
				node("本文", 20, 160, 280, 22, { text: "畑から直接お届けします。" }),
				node("ボタン", 20, 200, 120, 40, { text: "詳しく見る" }),
			],
		}),
	],
});

type Expected = { verdict: Verdict; offsets: string[] };

/**
 * 実装版でずらした辺。新旧どちらの出力の書き方にも寄せない正解として使う。
 * element はデザイン版での要素の範囲（比較対象の左上を原点とする CSS px）。kinds は、画像から測るときにずれが見える縁
 */
export type PlantedShift = { element: Rect; kinds: ("box" | "text")[]; side: Side; offset: number };

const CARD: Rect = { x: 40, y: 30, width: 320, height: 260 };
const TITLE: Rect = { x: 60, y: 156, width: 280, height: 28 };
const BUTTON: Rect = { x: 60, y: 230, width: 120, height: 40 };

export type Sample = {
	id: string;
	title: string;
	html: string;
	design: string;
	cssAddedForActual: string;
	byImage: Expected;
	byFigma: Expected | null;
	planted: PlantedShift[];
};

const card = { html: CARD_PAGE, design: CARD_STYLE };

export const SAMPLES: Sample[] = [
	{
		...card,
		id: "same",
		title: "デザインと同じ",
		cssAddedForActual: "",
		byImage: { verdict: "pass", offsets: [] },
		byFigma: { verdict: "pass", offsets: [] },
		planted: [],
	},
	{
		...card,
		id: "button-right-3px",
		title: "ボタンが右に 3px ずれている",
		cssAddedForActual: "#button { left: 23px }",
		byImage: { verdict: "fail", offsets: ["#button: 左辺が右へ 3px、右辺が右へ 3px", "#button の文字: 左辺が右へ 3px、右辺が右へ 3px"] },
		byFigma: { verdict: "fail", offsets: ["ボタン: 左辺が右へ 3px、右辺が右へ 3px"] },
		planted: [
			{ element: BUTTON, kinds: ["box", "text"], side: "left", offset: 3 },
			{ element: BUTTON, kinds: ["box", "text"], side: "right", offset: 3 },
		],
	},
	{
		...card,
		id: "card-wider-2px",
		title: "カードの幅が 2px 広い",
		cssAddedForActual: "#card { width: 322px }",
		byImage: { verdict: "fail", offsets: ["#card: 右辺が右へ 2px"] },
		byFigma: { verdict: "fail", offsets: ["カード: 右辺が右へ 2px"] },
		planted: [{ element: CARD, kinds: ["box"], side: "right", offset: 2 }],
	},
	{
		...card,
		id: "title-down-2px",
		title: "文字が下に 2px ずれている",
		cssAddedForActual: "#title { top: 128px }",
		byImage: { verdict: "fail", offsets: ["#title の文字: 上辺が下へ 2px、下辺が下へ 2px"] },
		byFigma: { verdict: "fail", offsets: ["見出し: 上辺が下へ 2px、下辺が下へ 2px"] },
		planted: [
			{ element: TITLE, kinds: ["text"], side: "top", offset: 2 },
			{ element: TITLE, kinds: ["text"], side: "bottom", offset: 2 },
		],
	},
	{
		...card,
		id: "button-color",
		title: "ボタンの色だけが違う",
		cssAddedForActual: "#button { background: #1f9d55 }",
		byImage: { verdict: "fail", offsets: [] },
		byFigma: { verdict: "fail", offsets: [] },
		planted: [],
	},
	{
		id: "full-photo",
		title: "写真 1 枚が全面を占める",
		html: FULL_PHOTO_PAGE,
		design: FULL_PHOTO_STYLE,
		cssAddedForActual: "",
		byImage: { verdict: "unmeasurable", offsets: [] },
		byFigma: null,
		planted: [],
	},
];
