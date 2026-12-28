import { onTestFinished, test } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../plugin/scripts/design-diff.mjs", import.meta.url));

test("--build に渡したコマンドは、実行せずにエラーで終わる", () => {
	const project = mkdtempSync(join(tmpdir(), "design-diff-build-"));
	onTestFinished(() => rmSync(project, { recursive: true, force: true }));
	const marker = join(project, "built");
	const { status, stderr } = spawnSync(process.execPath, [script, "--build", `touch '${marker}'`], { cwd: project, encoding: "utf8" });
	assert.equal(status, 1);
	assert.match(stderr, /--build は廃止しました/);
	assert.equal(existsSync(marker), false);
});
