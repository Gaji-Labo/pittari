import { afterAll, beforeEach, describe, test } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../plugin/scripts/design-target.mjs", import.meta.url));

describe("design-target", () => {
	const base = mkdtempSync(join(tmpdir(), "design-target-"));
	afterAll(() => rmSync(base, { recursive: true, force: true }));
	let project: string;
	beforeEach(() => {
		project = mkdtempSync(join(base, "project-"));
	});

	const run = (args: string[], input = "") => spawnSync(process.execPath, [script, ...args], { cwd: project, input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: "" } });
	const register = (session: string) => run(["register", "--session", session, "--selector", "#cv", "--width", "375"]);
	function stop(session: string): { decision: string; reason: string } | null {
		const { status, stdout, stderr } = run(["stop-hook"], JSON.stringify({ session_id: session, cwd: project }));
		assert.equal(status, 0, stderr);
		return stdout === "" ? null : JSON.parse(stdout);
	}
	function recordRun(pass: boolean) {
		mkdirSync(join(project, ".design-diff", "cv-375"), { recursive: true });
		const result = { at: new Date().toISOString(), pass, pixelPass: pass, diffRatio: pass ? 0 : 0.5, layoutMismatched: null, edgeMismatched: null, treeHash: null };
		appendFileSync(join(project, ".design-diff", "cv-375", "runs.jsonl"), `${JSON.stringify(result)}\n`);
	}

	test("登録した比較対象の差分チェックを実行しないまま終えようとすると止める", () => {
		assert.equal(register("s1").status, 0);
		const output = stop("s1");
		assert.equal(output?.decision, "block");
		assert.match(output.reason, /cv-375: 差分チェックを一度も実行していない/);
	});

	test("合格したら止めない", () => {
		register("s1");
		recordRun(true);
		assert.equal(stop("s1"), null);
	});

	test("前回止めたときから何も変わっていなければ止めず、新しい実行が不合格ならまた止める", () => {
		register("s1");
		assert.equal(stop("s1")?.decision, "block");
		assert.equal(stop("s1"), null);
		recordRun(false);
		assert.equal(stop("s1")?.decision, "block");
	});

	test("登録し直しても、それまでの調整を数え続ける", () => {
		register("s1");
		for (let i = 0; i < 4; i++) recordRun(false);
		register("s1");
		assert.equal(stop("s1"), null);
	});

	test("比較対象を登録していないセッションは止めない", () => {
		register("s1");
		assert.equal(stop("s2"), null);
	});

	test("置き換えられていない ${CLAUDE_SESSION_ID} では登録しない", () => {
		const { status, stderr } = register("${CLAUDE_SESSION_ID}");
		assert.equal(status, 1);
		assert.match(stderr, /--session がセッション ID になっていません/);
	});
});
