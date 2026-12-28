import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { accessSync, constants, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const plugin = fileURLToPath(new URL("../plugin/", import.meta.url));
type Hook = { command: string; onFailure?: string };
type HookGroup = { matcher?: string; hooks: Hook[] };

const read = (path: string) => readFileSync(join(plugin, path), "utf8");
const filesIn = (dir: string) => readdirSync(join(plugin, dir), { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);

const commands = filesIn("bin");
const skill = read("skills/design-to-code/SKILL.md");
const skillFrontmatter = skill.split(/^---$/m)[1] ?? "";
const pluginHooks: Record<string, HookGroup[]> = JSON.parse(read("hooks/hooks.json")).hooks;

describe("プラグインの構成", () => {
	test("配布する plugin/ にテストを含めない", () => {
		const shipped = readdirSync(plugin, { recursive: true, encoding: "utf8" }).filter((path) => !path.startsWith("node_modules"));
		assert.deepEqual(shipped.filter((path) => /\.test\.|(^|\/)tests?(\/|$)/.test(path)), []);
	});

	for (const command of commands) {
		test(`bin/${command} は実行できる`, () => assert.doesNotThrow(() => accessSync(join(plugin, "bin", command), constants.X_OK)));
	}

	test("scripts/ の直下には、bin・hook から起動する入口だけを置く", () => {
		const launchers = [...commands.map((command) => read(`bin/${command}`)), JSON.stringify(pluginHooks), skillFrontmatter].join("\n");
		const launched = new Set([...launchers.matchAll(/scripts\/([\w-]+\.mjs)/g)].map(([, name]) => name));
		assert.deepEqual(filesIn("scripts").sort(), [...launched].sort());
	});

	test("scripts/modules/ の部品には、入口と同じ design- の接頭辞を付けない", () => {
		assert.deepEqual(filesIn("scripts/modules").filter((name) => name.startsWith("design-")), []);
	});

	test("scripts/modules/ の部品は、入口を import しない", () => {
		const importsEntry = (name: string) => /from "\.\.\/design-/.test(read(`scripts/modules/${name}`));
		assert.deepEqual(filesIn("scripts/modules").filter(importsEntry), []);
	});

	test("Chromium を同梱する playwright ではなく、playwright-core に依存する", () => {
		const dependencies = Object.keys(JSON.parse(read("package.json")).dependencies);
		assert.ok(dependencies.includes("playwright-core"));
		assert.ok(!dependencies.includes("playwright"));
	});

	test("版は git タグだけで管理し、plugin.json に番号を書かない", () => {
		assert.equal(JSON.parse(read(".claude-plugin/plugin.json")).version, undefined);
	});
});

describe("hook の登録", () => {
	test("Stop hook は、スキルを呼んだセッションでだけ動くよう、スキルの frontmatter に置く", () => {
		assert.match(skillFrontmatter, /^ {2}Stop:$/m);
		assert.match(skillFrontmatter, /design-target\.mjs" stop-hook/);
		assert.equal(pluginHooks.Stop, undefined);
	});

	const hooksOn = (event: string, matcher?: string) => (pluginHooks[event] ?? []).filter((group) => group.matcher === matcher).flatMap(({ hooks }) => hooks);
	const launchesApproval = (hook: Hook) => basename(hook.command.split('"')[1] ?? "") === "design-approval.mjs";
	test("承認の hook が失敗したら、Bash の実行を止める", () => {
		const approval = hooksOn("PreToolUse", "Bash").filter(launchesApproval);
		assert.deepEqual(approval.map((hook) => hook.onFailure), ["block"]);
	});
	for (const [event, matcher] of [["PostToolUse", "Bash"], ["PostToolUseFailure", "Bash"], ["SessionEnd", undefined]] as const) {
		test(`承認した宛先を覚える・忘れるため、${event} でも承認の hook を動かす`, () => {
			assert.ok(hooksOn(event, matcher).some(launchesApproval));
		});
	}
});
