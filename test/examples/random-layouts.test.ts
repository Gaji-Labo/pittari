import { describe, test } from "vitest";
import assert from "node:assert/strict";
import type { Rect } from "../../plugin/src/compare/types.ts";
import { PAGE_SIZE } from "./examples.ts";
import { type LayoutBox, randomLayout, shiftedRect, toCase } from "./random-layouts.ts";

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (rect: Rect, parent: { width: number; height: number }) =>
	rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= parent.width && rect.y + rect.height <= parent.height;

function siblingGroups(seed: number, afterShift: boolean): { siblings: { box: LayoutBox; rect: Rect }[]; parent: { width: number; height: number } }[] {
	const { boxes, shift } = randomLayout(seed);
	const rectOf = (box: LayoutBox) => (afterShift && shift?.box === box ? shiftedRect(box, shift) : box.rect);
	return [
		{ siblings: boxes.map((box) => ({ box, rect: rectOf(box) })), parent: PAGE_SIZE },
		...boxes.map((container) => ({ siblings: container.children.map((box) => ({ box, rect: rectOf(box) })), parent: rectOf(container) })),
	];
}

describe("ランダムなレイアウト", () => {
	test("同じ種からは同じ見本ができる", () => {
		for (const seed of SEEDS.slice(0, 20)) assert.deepEqual(toCase(randomLayout(seed)), toCase(randomLayout(seed)));
	});

	test("要素の id・Figma のノード名・文字は、見本の中で重ならない", () => {
		for (const seed of SEEDS) {
			const { boxes } = randomLayout(seed);
			const all = [...boxes, ...boxes.flatMap((box) => box.children)];
			const texts = all.flatMap((box) => (box.text ? [box.text] : []));
			assert.equal(new Set(all.map((box) => box.id)).size, all.length, `種 ${seed}`);
			assert.equal(new Set(all.map((box) => box.name)).size, all.length, `種 ${seed}`);
			assert.equal(new Set(texts).size, texts.length, `種 ${seed}`);
		}
	});

	for (const [afterShift, name] of [
		[false, "デザイン版"],
		[true, "実装版"],
	] as const) {
		test(`${name}では、兄弟の要素どうしが重ならず、親からはみ出さない`, () => {
			for (const seed of SEEDS) {
				for (const { siblings, parent } of siblingGroups(seed, afterShift)) {
					for (const [i, a] of siblings.entries()) {
						assert.ok(inside(a.rect, parent), `種 ${seed} の #${a.box.id}`);
						for (const b of siblings.slice(i + 1)) assert.ok(!overlaps(a.rect, b.rect), `種 ${seed} の #${a.box.id} と #${b.box.id}`);
					}
				}
			}
		});
	}

	test("ずらしたあとも、文字は箱の幅に収まる", () => {
		for (const seed of SEEDS) {
			const { shift } = randomLayout(seed);
			if (!shift?.box.text) continue;
			assert.ok(shiftedRect(shift.box, shift).width >= shift.box.text.length * 14 + 16, `種 ${seed}`);
		}
	});

	test("高さを変えても、文字の行の高さはデザイン版と同じにする", () => {
		for (const seed of SEEDS) {
			const layout = randomLayout(seed);
			if (layout.shift?.type !== "resize" || !layout.shift.box.text) continue;
			const sample = toCase(layout);
			const lineHeightOf = (css: string) => css.match(new RegExp(`#${layout.shift!.box.id} \\{[^}]*font: 14px/(\\d+)px`))?.[1];
			assert.equal(lineHeightOf(sample.cssAddedForActual), lineHeightOf(sample.design), `種 ${seed}`);
		}
	});

	test("枠線だけの入れ物の子は、CSS の位置に親の枠線の太さを足すと、Figma のデータの位置になる", () => {
		let checked = 0;
		for (const seed of SEEDS) {
			const layout = randomLayout(seed);
			const sample = toCase(layout);
			for (const parent of layout.boxes) {
				if (parent.paint.kind !== "border") continue;
				for (const child of parent.children) {
					const left = Number(sample.design.match(new RegExp(`#${child.id} \\{ left: (-?\\d+)px`))?.[1]);
					assert.equal(left + parent.paint.width, child.rect.x, `種 ${seed} の #${child.id}`);
					checked++;
				}
			}
		}
		assert.ok(checked > 0);
	});

	test("ずらした見本は、正解の要素がページにあり、合否の正解は fail になる", () => {
		for (const seed of SEEDS) {
			const sample = toCase(randomLayout(seed));
			for (const { element } of sample.planted) assert.ok(sample.html.includes(`id="${element.slice(1)}"`), `種 ${seed}`);
			assert.equal(sample.verdicts.image, sample.planted.length > 0 ? "fail" : "pass", `種 ${seed}`);
		}
	});

	test("300 の種には、ずらした見本と、ずらしていない見本の両方が含まれる", () => {
		const shifts = SEEDS.map((seed) => randomLayout(seed).shift);
		assert.ok(shifts.some((shift) => shift === null));
		assert.ok(shifts.some((shift) => shift?.type === "move"));
		assert.ok(shifts.some((shift) => shift?.type === "resize"));
	});
});
