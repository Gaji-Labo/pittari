import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

// 用語でない普通の言葉としても使うので、文字列の一致では誤用と見分けられない
const ORDINARY_WORDS = ["組", "対象"];
const avoided = [...read("GLOSSARY.md").matchAll(/^_Avoid_: (.+)$/gm)].flatMap(([, words]) => words!.split("、")).filter((word) => !ORDINARY_WORDS.includes(word));

const documents = ["README.md", ...["docs", "plugin"].flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: "utf8" }).map((path) => join(dir, path)))].filter((path) => /\.(md|mjs|ts)$/.test(path) && !path.includes("node_modules"));

describe("用語集で避けると決めた呼び方を、文書とコードに使わない", () => {
	test("用語集から避ける呼び方を読み取れる", () => assert.ok(avoided.length > 0));
	for (const word of avoided) {
		test(word, () => assert.deepEqual(documents.filter((path) => read(path).includes(word)), []));
	}
});
