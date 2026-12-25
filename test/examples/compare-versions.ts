// Chrome を起動するので、サンドボックスの外で実行する
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { withCapture } from "../../plugin/src/capture/capture.ts";
import type { PageElement } from "../../plugin/src/capture/collect-elements.ts";
import { judge } from "../../plugin/src/compare/verdict.ts";
import { encodePng } from "../../plugin/src/report/png.ts";
import { CONDITION_CASES } from "./condition-samples.ts";
import { PAGE_SIZE, SAMPLES } from "./examples.ts";
import { LIMITS, measureSample, SELECTOR } from "./measure-sample.ts";
import { randomCases } from "./random-layouts.ts";
import { runOld } from "./run-old.ts";
import { type CompareCase, type Method, newByFigma, newByImage, type Outcome, type Score, score, shortfalls, truths } from "./scoring.ts";
import { pageHtml, startSampleServer } from "./server.ts";

const OUTPUT = fileURLToPath(new URL("../../.design-diff/compare-versions/", import.meta.url));
const METHODS = ["image", "figma"] as const satisfies readonly Method[];
const METHOD_NAMES: Record<Method, string> = { image: "画像", figma: "Figma" };
const VERSIONS = [
	["old", "旧版"],
	["new", "新版"],
] as const;

const { values } = parseArgs({ options: { count: { type: "string", default: "20" }, seed: { type: "string", default: "1" } } });
const count = Number(values.count);
const seed = Number(values.seed);

const fixedCases: CompareCase[] = SAMPLES.map((sample) => ({
	...sample,
	verdicts: { image: sample.byImage.verdict, figma: sample.byFigma?.verdict ?? null },
}));
const groups: { name: string; cases: CompareCase[]; alwaysShown: boolean }[] = [
	{ name: "固定の見本", cases: fixedCases, alwaysShown: true },
	{ name: "条件ごとの見本", cases: CONDITION_CASES, alwaysShown: true },
	{ name: `ランダムな見本（種 ${seed}〜${seed + count - 1}）`, cases: randomCases(seed, count), alwaysShown: false },
];
const cases = groups.flatMap((group) => group.cases);

type Pair = { old: Score; new: Score };
type CaseResult = { id: string; title: string; scores: Partial<Record<Method, Pair>> };

mkdirSync(`${OUTPUT}design/`, { recursive: true });
mkdirSync(`${OUTPUT}pages/`, { recursive: true });
for (const c of cases) {
	writeFileSync(`${OUTPUT}pages/${c.id}-design.html`, pageHtml(c, "design"));
	writeFileSync(`${OUTPUT}pages/${c.id}-actual.html`, pageHtml(c, "actual"));
}

const startedAt = Date.now();
const { origin, close } = await startSampleServer(cases);
const captured = new Map<string, { designElements: PageElement[]; outcomes: Partial<Record<Method, Outcome>> }>();
const results: CaseResult[] = [];
try {
	await withCapture({ url: origin }, async (capture) => {
		for (const c of cases) {
			const { design, actual, pixels, byImage, byFigma } = await measureSample(capture, origin, c);
			writeFileSync(`${OUTPUT}design/${c.id}.png`, encodePng(design.image));
			const pixelRatio = pixels.ratio;
			const outcomes: Partial<Record<Method, Outcome>> = {
				image: { verdict: judge(byImage, pixelRatio, LIMITS), pixelRatio, reports: newByImage(actual.elements, byImage, LIMITS.offset) },
			};
			if (c.figma && byFigma) {
				outcomes.figma = { verdict: judge(byFigma, pixelRatio, LIMITS), pixelRatio, reports: newByFigma(c.figma, byFigma, LIMITS.offset) };
			}
			captured.set(c.id, { designElements: design.elements, outcomes });
		}
	});

	// 旧版は自分で Chrome を起動するので、新版の Chrome を閉じてから 1 つずつ流す
	const oldRun = { project: `${OUTPUT}old-project/`, origin, selector: SELECTOR, size: PAGE_SIZE, limits: LIMITS };
	const total = cases.reduce((sum, c) => sum + (c.figma ? 2 : 1), 0);
	let done = 0;
	for (const c of cases) {
		const { designElements, outcomes } = captured.get(c.id)!;
		const scores: CaseResult["scores"] = {};
		for (const method of METHODS) {
			const next = outcomes[method];
			const verdict = c.verdicts[method];
			if (!next || !verdict) continue;
			console.error(`旧版を実行中 ${++done}/${total}: ${c.id} ${METHOD_NAMES[method]}`);
			const old = await runOld(oldRun, c, `${OUTPUT}design/${c.id}.png`, method);
			const expected = truths(c.planted, method, designElements);
			scores[method] = { old: score(old, expected, verdict), new: score(next, expected, verdict) };
		}
		results.push({ id: c.id, title: c.title, scores });
	}
} finally {
	close();
}

writeFileSync(`${OUTPUT}results.json`, JSON.stringify({ seed, count, results }, null, "\t"));

const percent = (ratio: number | null) => (ratio === null ? "—" : `${(ratio * 100).toFixed(2)}%`);
const hasTrouble = (s: Score) => !s.verdictCorrect || s.missed.length > 0 || s.extra.length > 0 || s.error !== undefined;
const newWorse: string[] = [];
const oldWorse: string[] = [];
const oldFailures: string[] = [];
const totals = groups.map(() =>
	Object.fromEntries(METHODS.flatMap((method) => VERSIONS.map(([version]) => [`${method}-${version}`, { cases: 0, correct: 0, found: 0, planted: 0, extra: 0 }]))),
);

for (const { id, title, scores } of results) {
	const pairs = Object.entries(scores) as [Method, Pair][];
	const groupIndex = groups.findIndex((group) => group.cases.some((c) => c.id === id));
	const show = groups[groupIndex]!.alwaysShown || pairs.some(([, pair]) => hasTrouble(pair.old) || hasTrouble(pair.new));
	if (show) console.log(`\n■ ${title}（${OUTPUT}pages/${id}-design.html）`);
	for (const [method, pair] of pairs) {
		if (pair.old.error !== undefined) {
			oldFailures.push(`${id} ${METHOD_NAMES[method]}`);
			console.log(`  ${METHOD_NAMES[method]}: 旧版の実行に失敗したので比べない: ${pair.old.error}`);
			continue;
		}
		for (const [version, name] of VERSIONS) {
			const s = pair[version];
			const total = totals[groupIndex]![`${method}-${version}`]!;
			total.cases++;
			total.correct += s.verdictCorrect ? 1 : 0;
			total.found += s.found;
			total.planted += s.planted;
			total.extra += s.extra.length;
			if (!show) continue;
			const mark = s.verdictCorrect ? "✓" : "✗";
			console.log(
				`  ${METHOD_NAMES[method]} ${name}: ${mark} ${s.verdict}　ずれ ${s.found}/${s.planted} 件　正解に無い報告 ${s.extra.length} 件　画素の差分 ${percent(s.pixelRatio)}`,
			);
			for (const line of s.missed) console.log(`      見落とし: ${line}`);
			for (const { label } of s.extra) console.log(`      正解に無い報告: ${label}`);
		}
		for (const line of shortfalls(pair.new, pair.old)) {
			newWorse.push(`${id} ${METHOD_NAMES[method]}: ${line}`);
			console.log(`  ⚠ 新版が劣る（${METHOD_NAMES[method]}）: ${line}`);
		}
		for (const line of shortfalls(pair.old, pair.new)) {
			oldWorse.push(`${id} ${METHOD_NAMES[method]}: ${line}`);
			if (show) console.log(`  ・旧版が劣る（${METHOD_NAMES[method]}）: ${line}`);
		}
	}
}

console.log("\n■ 集計");
for (const [i, group] of groups.entries()) {
	console.log(`  ${group.name} ${group.cases.length} 件`);
	for (const method of METHODS) {
		for (const [version, name] of VERSIONS) {
			const t = totals[i]![`${method}-${version}`]!;
			console.log(`    ${METHOD_NAMES[method]} ${name}: 合否が正しい ${t.correct}/${t.cases} 件　見つけたずれ ${t.found}/${t.planted} 件　正解に無い報告 ${t.extra} 件`);
		}
	}
}
console.log(`  新版が劣るところ: ${newWorse.length} か所${newWorse.length ? `\n${newWorse.map((line) => `    ${line}`).join("\n")}` : ""}`);
console.log(`  旧版が劣るところ: ${oldWorse.length} か所${oldWorse.length ? `\n${oldWorse.map((line) => `    ${line}`).join("\n")}` : ""}`);
console.log(`  旧版の実行に失敗して比べられなかったもの: ${oldFailures.length} 件${oldFailures.length ? `\n${oldFailures.map((line) => `    ${line}`).join("\n")}` : ""}`);
console.log(`  所要時間: ${Math.round((Date.now() - startedAt) / 1000)} 秒`);
console.log(`結果: ${OUTPUT}results.json`);
if (newWorse.length > 0 || oldFailures.length > 0) process.exitCode = 1;
