import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { type DomElement, type FigmaNode, measureByFigma } from "../../plugin/src/compare/figma.ts";
import { type ImageElement, measureByImage, SEARCH_RANGE_CSS_PX } from "../../plugin/src/compare/image.ts";
import { comparePixels } from "../../plugin/src/compare/pixels.ts";
import { type Measurement, type Rect, SIDES } from "../../plugin/src/compare/types.ts";
import { judge } from "../../plugin/src/compare/verdict.ts";
import { BLACK, BLUE, type Color, draw, drawGappedText, GREEN, move, RED, WHITE } from "./draw.ts";

const SIZE = { width: 120, height: 90 };
const BOX: Rect = { x: 30, y: 30, width: 50, height: 24 };
const LIMITS = { offset: 1, pixelRatio: 0.02 };
const SCALES = [1, 2, 3];
const SHIFTS = [-8, -3, -1, 1, 3, 8];

type Outcome = number | Measurement["status"];

const offsets = (measurements: Measurement[]) =>
	Object.fromEntries(measurements.map((m) => ["side" in m ? m.side : "-", m.status === "measured" ? m.offset : m.status]));
const all = (left: Outcome, right: Outcome, top: Outcome, bottom: Outcome) => ({ left, right, top, bottom });

const METHODS: Record<string, (design: Rect, actual: Rect, scale: number) => Measurement[]> = {
	"画像の箱": (design, actual, scale) =>
		measureByImage(
			[element("button", actual)],
			draw(SIZE, scale, [{ ...design, color: RED }]),
			draw(SIZE, scale, [{ ...actual, color: RED }]),
			scale,
		),
	"画像の文字": (design, actual, scale) =>
		measureByImage(
			[label(actual)],
			draw(SIZE, scale, drawGappedText(design, BLACK)),
			draw(SIZE, scale, drawGappedText(actual, BLACK)),
			scale,
		).filter((m) => m.kind === "text"),
	"Figma のデータ": (design, actual) =>
		measureByFigma(frame([{ ...node("button", design), text: "送信" }]), [dom("section", { x: 0, y: 0, ...SIZE }), dom("button", actual, "送信")], LIMITS.offset).filter(
			(m) => m.name === "button",
		),
};

function element(name: string, box: Rect, options: Partial<ImageElement> = {}): ImageElement {
	return { name, box, paintedSides: SIDES, maxCornerRadius: 0, clip: null, textLines: [], ...options };
}
function label(line: Rect): ImageElement {
	return element("label", { x: 0, y: 0, ...SIZE }, { paintedSides: [], textLines: [line] });
}
function node(name: string, rect: Rect, children: FigmaNode[] = []): FigmaNode {
	return { name, ...rect, children };
}
function frame(children: FigmaNode[]): FigmaNode {
	return node("section", { x: 500, y: 700, ...SIZE }, children);
}
function dom(name: string, box: Rect, text = ""): DomElement {
	return { name, box, text };
}
function measured(offset: number): Measurement {
	return { name: "button", kind: "box", status: "measured", side: "left", offset };
}

describe("位置と寸法", () => {
	test("同じものどうしなら、ずれは 0", () => {
		for (const [method, measure] of Object.entries(METHODS)) {
			for (const scale of SCALES) {
				assert.deepEqual(offsets(measure(BOX, BOX, scale)), all(0, 0, 0, 0), `${method} ${scale} 倍`);
			}
		}
	});

	test("実装を右か下へ n px ずらせば n、左か上へずらせば −n と、CSS px で出る", () => {
		for (const [method, measure] of Object.entries(METHODS)) {
			for (const scale of SCALES) {
				for (const n of SHIFTS) {
					assert.deepEqual(offsets(measure(BOX, move(BOX, n, 0), scale)), all(n, n, 0, 0), `${method} ${scale} 倍 左右に ${n}px`);
					assert.deepEqual(offsets(measure(BOX, move(BOX, 0, n), scale)), all(0, 0, n, n), `${method} ${scale} 倍 上下に ${n}px`);
				}
			}
		}
	});

	test("片側の辺だけを動かせば、その辺だけがずれる", () => {
		for (const [method, measure] of Object.entries(METHODS)) {
			for (const scale of SCALES) {
				for (const n of [-3, -2, 2, 3]) {
					const label = `${method} ${scale} 倍 ${n}px`;
					assert.deepEqual(offsets(measure(BOX, { ...BOX, x: BOX.x + n, width: BOX.width - n }, scale)), all(n, 0, 0, 0), `${label} 左辺`);
					assert.deepEqual(offsets(measure(BOX, { ...BOX, width: BOX.width + n }, scale)), all(0, n, 0, 0), `${label} 右辺`);
					assert.deepEqual(offsets(measure(BOX, { ...BOX, y: BOX.y + n, height: BOX.height - n }, scale)), all(0, 0, n, 0), `${label} 上辺`);
					assert.deepEqual(offsets(measure(BOX, { ...BOX, height: BOX.height + n }, scale)), all(0, 0, 0, n), `${label} 下辺`);
				}
			}
		}
	});

	test("許容範囲ちょうどなら合格、超えたら不合格", () => {
		for (const sign of [-1, 1]) {
			assert.equal(judge([measured(sign * LIMITS.offset)], 0, LIMITS), "pass");
			assert.equal(judge([measured(sign * (LIMITS.offset + 0.1))], 0, LIMITS), "fail");
		}
		assert.equal(judge([measured(0)], LIMITS.pixelRatio, LIMITS), "pass");
		assert.equal(judge([measured(0)], LIMITS.pixelRatio + 0.001, LIMITS), "fail");
	});

	test("測れなかったものを、合格に数えない", () => {
		const subject = { name: "button", kind: "box" } as const;
		const unmeasurable: Measurement = { ...subject, status: "unmeasurable", side: "left" };
		assert.equal(judge([], 0, LIMITS), "unmeasurable", "測る辺が無い");
		assert.equal(judge([unmeasurable], 0, LIMITS), "unmeasurable", "どの辺も測れない");
		assert.equal(judge([measured(0)], null, LIMITS), "unmeasurable", "画素を 1 つも比べていない");
		assert.equal(judge([measured(0), unmeasurable], 0, LIMITS), "pass", "測れた辺がどれも許容範囲に収まる");
		for (const missing of [
			{ ...subject, status: "not-found", side: "left" },
			{ ...subject, status: "no-match" },
			{ ...subject, status: "ambiguous", candidates: ["a", "b"] },
		] satisfies Measurement[]) {
			assert.equal(judge([measured(0), missing], 0, LIMITS), "fail", missing.status);
		}

		const photo = draw(SIZE, 1, [{ x: 0, y: 0, ...SIZE, color: GREEN }]);
		const fullBleed = measureByImage([element("photo", { x: 0, y: 0, ...SIZE })], photo, photo, 1);
		assert.deepEqual(offsets(fullBleed), Object.fromEntries(SIDES.map((side) => [side, "unmeasurable"])));
	});

	test("縁を 1 本も測れなくても、画素の差分が許容範囲を超えていれば「不合格」にする", () => {
		const unmeasurable: Measurement = { name: "photo", kind: "box", status: "unmeasurable", side: "left" };
		assert.equal(judge([], LIMITS.pixelRatio + 0.001, LIMITS), "fail");
		assert.equal(judge([unmeasurable], LIMITS.pixelRatio + 0.001, LIMITS), "fail");
		assert.equal(judge([unmeasurable], LIMITS.pixelRatio, LIMITS), "unmeasurable");
	});
});

describe("画像から測るとき", () => {
	const button = element("button", BOX);
	const notMeasured = "unmeasurable";

	test("探す範囲に同じ縁が無ければ、px の値を出さず「見つからない」と報告する", () => {
		const notFound = Object.fromEntries(SIDES.map((side) => [side, "not-found"]));
		for (const scale of SCALES) {
			const actual = draw(SIZE, scale, [{ ...BOX, color: RED }]);
			const far = move(BOX, SEARCH_RANGE_CSS_PX + 1, SEARCH_RANGE_CSS_PX + 1);
			assert.deepEqual(offsets(measureByImage([button], draw(SIZE, scale, [{ ...far, color: RED }]), actual, scale)), notFound, `${scale} 倍 範囲の外`);
			assert.deepEqual(offsets(measureByImage([button], draw(SIZE, scale, []), actual, scale)), notFound, `${scale} 倍 デザインに無い`);

			const text = measureByImage([label(BOX)], draw(SIZE, scale, []), draw(SIZE, scale, drawGappedText(BOX, BLACK)), scale).filter((m) => m.kind === "text");
			assert.deepEqual(offsets(text), notFound, `${scale} 倍 文字がデザインに無い`);
		}
	});

	test("近くに別の要素があっても、その縁と取り違えない", () => {
		for (const scale of SCALES) {
			for (const color of [BLUE, GREEN, BLACK] satisfies Color[]) {
				const designWithNeighbor = [{ ...BOX, color: RED }, { ...BOX, x: BOX.x + BOX.width + 4, width: 20, color }];
				const actualMovedRight = [{ ...move(BOX, 6, 0), color: RED }];
				const shifted: ImageElement = { ...button, box: move(BOX, 6, 0) };
				assert.deepEqual(
					offsets(measureByImage([shifted], draw(SIZE, scale, designWithNeighbor), draw(SIZE, scale, actualMovedRight), scale)),
					all(6, 6, 0, 0),
					`${scale} 倍 ${color} 箱`,
				);

				const neighbor = { x: BOX.x + BOX.width + 9, y: BOX.y, width: 12, height: BOX.height, color };
				const text = measureByImage(
					[label(move(BOX, 3, 0))],
					draw(SIZE, scale, [...drawGappedText(BOX, BLACK), neighbor]),
					draw(SIZE, scale, [...drawGappedText(move(BOX, 3, 0), BLACK), neighbor]),
					scale,
				).filter((m) => m.kind === "text");
				assert.deepEqual(offsets(text), all(3, 3, 0, 0), `${scale} 倍 ${color} 文字`);
			}
		}
	});

	test("色だけが違う要素は、位置のずれとして報告しない", () => {
		for (const scale of SCALES) {
			for (const color of [BLUE, GREEN, BLACK]) {
				const measure = (design: Rect) =>
					offsets(measureByImage([button], draw(SIZE, scale, [{ ...design, color }]), draw(SIZE, scale, [{ ...BOX, color: RED }]), scale));
				assert.deepEqual(measure(BOX), all(0, 0, 0, 0), `${scale} 倍 ${color}`);
				const moved = measure(move(BOX, 5, 0));
				assert.deepEqual([moved.left, moved.right], ["not-found", "not-found"], `${scale} 倍 ${color} 色も位置も違えば、px の値を出さない`);
			}
		}
	});

	test("角丸の部分は、縁の照合に使わない", () => {
		for (const scale of SCALES) {
			const actualBox = move(BOX, 3, 0);
			const measure = (designRadius: number, actualRadius: number) =>
				offsets(
					measureByImage(
						[element("button", actualBox, { maxCornerRadius: actualRadius })],
						draw(SIZE, scale, [{ ...BOX, color: RED, radius: designRadius }]),
						draw(SIZE, scale, [{ ...actualBox, color: RED, radius: actualRadius }]),
						scale,
					),
				);
			assert.deepEqual(measure(9, 9), all(3, 3, 0, 0), `${scale} 倍 縁の大半が角丸`);
			assert.deepEqual(measure(4, 9), all(3, 3, 0, 0), `${scale} 倍 半径だけが違う`);
			const capsule = measure(BOX.height / 2, BOX.height / 2);
			assert.deepEqual([capsule.left, capsule.right], [notMeasured, notMeasured], `${scale} 倍 左右の縁に直線が無い`);
		}
	});

	test("親要素に切り取られて見えない縁は、測らない", () => {
		const clip = { ...BOX, width: 40, height: 20 };
		const edgesBehindClippedSides = [
			{ x: BOX.x + BOX.width, y: BOX.y, width: 10, height: BOX.height, color: BLUE },
			{ x: BOX.x, y: BOX.y + BOX.height, width: BOX.width, height: 10, color: BLUE },
		];
		const image = draw(SIZE, 1, [{ ...clip, color: RED }, ...edgesBehindClippedSides]);
		assert.deepEqual(offsets(measureByImage([element("photo", BOX, { clip })], image, image, 1)), all(0, notMeasured, 0, notMeasured));
		assert.deepEqual(offsets(measureByImage([element("photo", clip, { clip })], image, image, 1)), all(0, 0, 0, 0), "切り取る位置と同じ縁は見えている");

		const hidden = measureByImage([element("label", BOX, { clip, paintedSides: [], textLines: [edgesBehindClippedSides[0]!] })], image, image, 1);
		assert.ok(hidden.every((m) => m.status === notMeasured), "切り取られた文字の場所に写る別の要素を、文字とみなさない");

		const text = draw(SIZE, 1, drawGappedText(BOX, BLACK));
		const cut = draw(SIZE, 1, [...drawGappedText(BOX, BLACK), { x: 70, y: 0, width: 50, height: SIZE.height, color: WHITE }]);
		const partly = measureByImage([{ ...label(BOX), clip: { x: 0, y: 0, width: 70, height: SIZE.height } }], text, cut, 1);
		assert.deepEqual(offsets(partly.filter((m) => m.kind === "text")), all(0, notMeasured, 0, 0), "文字が途中で切れた側だけを測らない");
	});

	test("グラデーションの上の文字も、位置を測れる", () => {
		const gradient = Array.from({ length: SIZE.width }, (_, x) => ({ x, y: 0, width: 1, height: SIZE.height, color: [40 + x, 90 + x, 60 + x] as const }));
		for (const scale of SCALES) {
			for (const n of [0, 3]) {
				const actual = move(BOX, n, 0);
				const text = measureByImage(
					[label(actual)],
					draw(SIZE, scale, [...gradient, ...drawGappedText(BOX, WHITE)]),
					draw(SIZE, scale, [...gradient, ...drawGappedText(actual, WHITE)]),
					scale,
				);
				assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(n, n, 0, 0), `${scale} 倍 ${n}px`);
			}
		}
	});

	test("余白の小さいボタンの文字を、ボタンの外側と取り違えない", () => {
		const PADDING = { x: 6, y: 4 };
		const button = (text: Rect) => ({
			x: text.x - PADDING.x,
			y: text.y - PADDING.y,
			width: text.width + PADDING.x * 2,
			height: text.height + PADDING.y * 2,
			color: BLUE,
		});
		for (const scale of SCALES) {
			for (const [dx, dy] of [[0, 0], [3, 0], [0, 3]] as const) {
				const line = { x: 40, y: 40, width: 28, height: 12 };
				const actual = move(line, dx, dy);
				const text = measureByImage(
					[label(actual)],
					draw(SIZE, scale, [button(line), ...drawGappedText(line, WHITE)]),
					draw(SIZE, scale, [button(actual), ...drawGappedText(actual, WHITE)]),
					scale,
				);
				assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(dx, dx, dy, dy), `${scale} 倍 右へ ${dx}px、下へ ${dy}px`);
			}
		}
	});

	test("字の画素が範囲の半分を超えても、字を背景とみなさない", () => {
		const strokes = (x: number) =>
			Array.from({ length: 9 }, (_, i) => [
				{ x: x + i * 5, y: 30, width: 4, height: 12, color: [128, 128, 128] as const },
				{ x: x + i * 5 + 1, y: 30, width: 2, height: 12, color: BLACK },
			]).flat();
		for (const scale of SCALES) {
			for (const n of [0, 3]) {
				const text = measureByImage([label({ x: 30 + n, y: 30, width: 44, height: 12 })], draw(SIZE, scale, strokes(30)), draw(SIZE, scale, strokes(30 + n)), scale);
				assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(n, n, 0, 0), `${scale} 倍 ${n}px`);
			}
		}
	});

	test("文字の範囲の 1 辺に線が掛かっていても、線の色を背景とみなさない", () => {
		const wide = { x: 30, y: 30, width: 50, height: 12 };
		const tall = { x: 30, y: 20, width: 12, height: 50 };
		const cases = {
			上: [wide, { x: wide.x - 1, y: wide.y - 1, width: wide.width + 2, height: 1 }],
			下: [wide, { x: wide.x - 1, y: wide.y + wide.height, width: wide.width + 2, height: 1 }],
			左: [tall, { x: tall.x - 1, y: tall.y - 1, width: 1, height: tall.height + 2 }],
			右: [tall, { x: tall.x + tall.width, y: tall.y - 1, width: 1, height: tall.height + 2 }],
		} satisfies Record<string, [Rect, Rect]>;
		for (const [side, [line, rule]] of Object.entries(cases)) {
			const image = draw(SIZE, 1, [...drawGappedText(line, BLACK), { ...rule, color: BLUE }]);
			const text = measureByImage([label(line)], image, image, 1);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, 0, 0, 0), side);
		}
	});

	test("実装の文字と重なる位置に、デザインでは別の色の帯があっても、帯を文字の背景とみなさない", () => {
		const line = { x: 30, y: 20, width: 50, height: 12 };
		const shapes = (dy: number) => [...drawGappedText(move(line, 0, dy), BLACK), { x: 0, y: line.y + line.height + 2 + dy, width: SIZE.width, height: 30, color: BLUE }];
		for (const scale of SCALES) {
			const text = measureByImage([label(move(line, 0, 6))], draw(SIZE, scale, shapes(0)), draw(SIZE, scale, shapes(6)), scale);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, 0, 6, 6), `${scale} 倍`);
		}
	});

	test("文字と背景の色が入れ替わっていても、文字の位置を測れる", () => {
		for (const scale of SCALES) {
			const actual = move(BOX, 3, 0);
			const inverted = [{ x: 0, y: 0, ...SIZE, color: BLACK }, ...drawGappedText(BOX, WHITE)];
			const text = measureByImage([label(actual)], draw(SIZE, scale, inverted), draw(SIZE, scale, drawGappedText(actual, BLACK)), scale);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(3, 3, 0, 0), `${scale} 倍`);
		}
	});

	test("大きくずれて一部の字だけが重なるときも、上下を文字全体で測る", () => {
		const letters = (dy: number) => [30, 36, 42, 48, 54].map((x) => ({ x, y: (x === 36 || x === 54 ? 22 : 20) + dy, width: 3, height: 8, color: BLACK }));
		for (const n of [-8, 8]) {
			const text = measureByImage([label({ x: 30, y: 30 + n, width: 27, height: 10 })], draw(SIZE, 1, letters(10)), draw(SIZE, 1, letters(10 + n)), 1);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, 0, n, n), `${n}px`);
		}
	});

	test("実装の文字の範囲のすぐ外にある線を、文字に含めない", () => {
		const paleText = drawGappedText(BOX, [200, 200, 200]);
		for (const scale of SCALES) {
			const line = { x: 0, y: BOX.y + BOX.height + 1, width: SIZE.width, height: 2, color: BLACK };
			const text = measureByImage([label(BOX)], draw(SIZE, scale, paleText), draw(SIZE, scale, [...paleText, line]), scale);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, 0, 0, 0), `${scale} 倍`);
		}
	});

	test("デザインの画像より下にある文字は、「見つからない」と報告する", () => {
		const below = { ...BOX, y: SIZE.height + 2 };
		const taller = { ...SIZE, height: SIZE.height + BOX.height + 4 };
		const text = measureByImage([label(below)], draw(SIZE, 1, [{ x: 0, y: 0, ...SIZE, color: BLUE }]), draw(taller, 1, drawGappedText(below, BLACK)), 1);
		assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all("not-found", "not-found", "not-found", "not-found"));
	});

	test("探す範囲の端を越えて続く字を、範囲の端までの字とみなさない", () => {
		for (const scale of SCALES) {
			const wider = { ...BOX, width: BOX.width + SEARCH_RANGE_CSS_PX + 12 };
			const text = measureByImage([label(BOX)], draw(SIZE, scale, drawGappedText(wider, BLACK)), draw(SIZE, scale, drawGappedText(BOX, BLACK)), scale);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, "not-found", 0, 0), `${scale} 倍`);
		}
	});

	test("実装の文字の中にあるすき間は、デザインでも同じ文字列の中のすき間とみなす", () => {
		const bars = (rect: Rect) => [
			{ ...rect, height: 2, color: BLACK },
			{ ...rect, y: rect.y + rect.height - 2, height: 2, color: BLACK },
		];
		for (const scale of SCALES) {
			const text = measureByImage([label(move(BOX, 0, 3))], draw(SIZE, scale, bars(BOX)), draw(SIZE, scale, bars(move(BOX, 0, 3))), scale);
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, 0, 3, 3), `${scale} 倍 上下に離れた 2 本の横棒`);
		}
	});

	test("左右は、実装の文字のすき間より広い単語の間の空白も、同じ文字列に含める", () => {
		for (const scale of SCALES) {
			const nextWord = { x: BOX.x + BOX.width + 6, y: BOX.y, width: 1, height: BOX.height, color: BLACK };
			const text = measureByImage([label(BOX)], draw(SIZE, scale, [...drawGappedText(BOX, BLACK), nextWord]), draw(SIZE, scale, drawGappedText(BOX, BLACK)), scale);
			const designRight = nextWord.x + nextWord.width;
			assert.deepEqual(offsets(text.filter((m) => m.kind === "text")), all(0, BOX.x + BOX.width - designRight, 0, 0), `${scale} 倍`);
		}
	});

	test("背景も枠も無い要素の縁は、測らない", () => {
		const image = draw(SIZE, 1, [{ ...BOX, color: RED }]);
		assert.deepEqual(offsets(measureByImage([element("wrapper", BOX, { paintedSides: [] })], image, image, 1)), all(notMeasured, notMeasured, notMeasured, notMeasured));
		assert.deepEqual(
			offsets(measureByImage([element("item", BOX, { paintedSides: ["bottom"] })], image, image, 1)),
			all(notMeasured, notMeasured, notMeasured, 0),
			"下にだけ枠がある",
		);
	});
});

describe("Figma のデータで測るとき", () => {
	test("入れ子の要素の位置を、比べる要素の左上からの位置に直す", () => {
		const card = { x: 10, y: 20, width: 80, height: 60 };
		const icon = { x: 5, y: 7, width: 12, height: 12 };
		const inner = { x: 2, y: 3, width: 4, height: 4 };
		const root = frame([node("card", card, [node("icon", icon, [node("inner", inner)])])]);
		const elements = [
			dom("section", { x: 0, y: 0, ...SIZE }),
			dom("card", card),
			dom("icon", { ...icon, x: 15, y: 27 }),
			dom("inner", { ...inner, x: 17, y: 30 }),
		];
		const result = measureByFigma(root, elements, LIMITS.offset);
		assert.equal(result.length, 4 * SIDES.length);
		for (const m of result) assert.equal(m.status === "measured" && m.offset, 0, `${m.name} ${JSON.stringify(m)}`);
	});

	test("文字が同じ要素に対応付ける。候補を 1 つに絞れなければ、勝手に選ばず報告する", () => {
		const target = { ...node("title", BOX), text: "お知らせ" };
		const measureTitle = (elements: DomElement[]) => measureByFigma(frame([target]), elements, LIMITS.offset).filter((m) => m.name === "title");
		const decoy = dom("other", BOX, "別の文字");
		const far = dom("h2", move(BOX, 20, 0), " お知らせ\n");
		const matched = measureTitle([decoy, far]);
		assert.deepEqual(offsets(matched), all(20, 20, 0, 0), "位置が近い別の文字より、文字が同じ要素を選ぶ");

		const left = dom("a:nth-child(1)", move(BOX, -20, 0), "お知らせ");
		const right = dom("a:nth-child(2)", move(BOX, 20, 0), "お知らせ");
		const ambiguous = measureTitle([left, right]);
		assert.deepEqual(
			ambiguous.map((m) => [m.status, m.status === "ambiguous" && m.candidates.toSorted()]),
			[["ambiguous", [left.name, right.name]]],
			"同じ文字の要素が、同じだけ離れて 2 つある",
		);

		const missing = measureTitle([decoy]);
		assert.deepEqual(missing.map((m) => m.status), ["no-match"], "同じ文字の要素が無い");
	});

	test("同じ文字を持つ親子の要素は 1 つの文字として扱い、デザインに近いほうの箱で測る", () => {
		const root = frame([{ ...node("title", BOX), text: "お知らせ" }]);
		const measureTitle = (elements: DomElement[]) => offsets(measureByFigma(root, elements, LIMITS.offset).filter((m) => m.name === "title"));
		const inner = move(BOX, 3, 0);
		const outer = { ...inner, width: inner.width + 1 };
		for (const elements of [
			[dom("h2", outer, "お知らせ"), dom("span", inner, "お知らせ")],
			[dom("span", inner, "お知らせ"), dom("h2", outer, "お知らせ")],
		]) {
			assert.deepEqual(measureTitle(elements), all(3, 3, 0, 0));
		}
		const wide = { ...BOX, x: 0, width: SIZE.width };
		assert.deepEqual(measureTitle([{ ...dom("h2", wide, "お知らせ"), textBox: BOX }]), all(0, 0, 0, 0), "幅いっぱいの要素は、文字の範囲で測る");
		assert.deepEqual(measureTitle([{ ...dom("h2", BOX, "お知らせ"), textBox: { ...BOX, width: 20 } }]), all(0, 0, 0, 0), "要素の箱のほうが近い");
	});

	test("文字の無い要素は、幅と高さの平均と 16px の大きいほうより離れた要素に対応付けない", () => {
		for (const [size, limit] of [
			[{ width: 8, height: 8 }, 16],
			[{ width: 60, height: 20 }, 40],
		] as const) {
			const measure = (distance: number) =>
				measureByFigma(frame([node("icon", { x: 10, y: 10, ...size })]), [dom("svg", { x: 10 + distance, y: 10, ...size })], LIMITS.offset).filter(
					(m) => m.name === "icon",
				);
			assert.deepEqual(offsets(measure(limit)), all(limit, limit, 0, 0));
			assert.deepEqual(measure(limit + 1).map((m) => m.status), ["no-match"]);
		}
	});

	test("Figma で非表示の要素は比べない", () => {
		const hidden = { ...node("hidden", BOX, [node("child", { x: 0, y: 0, width: 5, height: 5 })]), hidden: true };
		const result = measureByFigma(frame([hidden]), [dom("section", { x: 0, y: 0, ...SIZE })], LIMITS.offset);
		assert.deepEqual([...new Set(result.map((m) => m.name))], ["section"]);
	});
});

describe("画素の差分", () => {
	const background = { x: 0, y: 0, ...SIZE, color: WHITE };
	const total = SIZE.width * SIZE.height;

	test("色を変えた画素の数と、報告する割合が一致する", () => {
		assert.equal(comparePixels(draw(SIZE, 1, [background]), draw(SIZE, 1, [background]), []).ratio, 0);
		for (const changed of [BOX, { x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, ...SIZE }]) {
			const count = changed.width * changed.height;
			const result = comparePixels(draw(SIZE, 1, [background]), draw(SIZE, 1, [background, { ...changed, color: RED }]), []);
			assert.deepEqual([result.count, result.ratio], [count, count / total]);
		}
		const shorter = comparePixels(draw(SIZE, 1, []), draw({ ...SIZE, height: SIZE.height - 10 }, 1, []), []);
		assert.equal(shorter.count, SIZE.width * 10, "片方の画像にしか無い部分は、違うと数える");
		assert.deepEqual([shorter.map.width, shorter.map.height], [SIZE.width, SIZE.height], "違う画素の地図は、大きいほうの画像に合わせる");
	});

	test("比較から外した範囲は、違っていても数えない", () => {
		const design = draw(SIZE, 1, [background]);
		const actual = draw(SIZE, 1, [background, { ...BOX, color: RED }]);
		const half = { ...BOX, width: BOX.width / 2 };
		const excluded = half.width * half.height;
		const result = comparePixels(design, actual, [half, half]);
		assert.deepEqual([result.count, result.ratio], [excluded, excluded / (total - excluded)], "重なった範囲は 1 回だけ外す");
		assert.equal(comparePixels(design, actual, [BOX]).ratio, 0);
		assert.equal(comparePixels(design, actual, [{ x: 0, y: 0, ...SIZE }]).ratio, null, "全体を外したら、割合を出さない");
	});

	test("違いが集まっている場所として、色を変えた範囲を、違う画素の多い順に指す", () => {
		const small = { x: 2, y: 2, width: 6, height: 5 };
		const result = comparePixels(
			draw(SIZE, 1, [background]),
			draw(SIZE, 1, [background, { ...small, color: BLUE }, { ...BOX, x: 60, color: RED }]),
			[],
		);
		assert.deepEqual(result.areas, [
			{ ...BOX, x: 60, count: BOX.width * BOX.height },
			{ ...small, count: small.width * small.height },
		]);
	});
});
