import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { placedNodes } from "../../plugin/src/compare/figma.ts";
import { CONDITION_CASES } from "./condition-samples.ts";

const byId = (id: string) => CONDITION_CASES.find((c) => c.id === id)!;

describe("条件ごとの見本", () => {
	test("見本の id は重ならない", () => {
		assert.equal(new Set(CONDITION_CASES.map((c) => c.id)).size, CONDITION_CASES.length);
	});

	test("どの条件にも、ずらしていない見本と、ずらした見本がある", () => {
		for (const condition of ["multi-line", "image", "shadow", "translucent", "gradient", "nested"]) {
			const cases = CONDITION_CASES.filter((c) => c.id.startsWith(condition));
			assert.ok(cases.some((c) => c.planted.length === 0 && c.cssAddedForActual === "" && c.verdicts.image === "pass"), condition);
			assert.ok(cases.some((c) => c.planted.length > 0 && c.cssAddedForActual !== "" && c.verdicts.image === "fail"), condition);
		}
	});

	test("入れ物をずらした見本では、中身の辺もずれの正解に入る", () => {
		const elements = new Set(byId("nested-moved-x").planted.map((p) => p.element));
		assert.deepEqual([...elements], ["#middle", "#inner", "#button"]);
	});

	test("塗りの無い文字だけの要素は、文字の辺だけを正解にする", () => {
		assert.deepEqual(byId("multi-line-moved-x").planted.map((p) => p.kinds), [["text"], ["text"]]);
	});

	test("Figma のデータの位置は、CSS の位置を親から順に足したものと同じになる", () => {
		const button = placedNodes(byId("nested-same").figma!).find((n) => n.name === "ボタン")!;
		assert.deepEqual([button.x, button.y], [30 + 20 + 30 + 40, 30 + 30 + 40 + 40]);
	});
});
