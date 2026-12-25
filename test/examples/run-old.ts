import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FigmaNode } from "../../plugin/src/compare/figma.ts";
import type { Limits } from "../../plugin/src/compare/verdict.ts";
import { type CompareCase, type Method, type Outcome, oldEdgeReports, oldLayoutReports } from "./scoring.ts";

const OLD_SCRIPT = fileURLToPath(new URL("../../plugin/scripts/design-diff.mjs", import.meta.url));

export function toMetadataXml(root: FigmaNode): { xml: string; texts: Record<string, string> } {
	const texts: Record<string, string> = {};
	let count = 0;
	const write = (node: FigmaNode, isRoot: boolean): string => {
		const id = `1:${++count}`;
		if (node.text !== undefined) texts[id] = node.text;
		const type = node.text !== undefined ? "text" : "frame";
		const attributes = `id="${id}" name="${node.name}" x="${isRoot ? 0 : node.x}" y="${isRoot ? 0 : node.y}" width="${node.width}" height="${node.height}"`;
		return node.children.length === 0
			? `<${type} ${attributes} />`
			: `<${type} ${attributes}>${node.children.map((child) => write(child, false)).join("")}</${type}>`;
	};
	return { xml: write(root, true), texts };
}

type OldRun = {
	/** 今の版は実行時のカレントディレクトリの .design-diff/ に読み書きするので、リポジトリの .design-diff/ と分ける */
	project: string;
	origin: string;
	selector: string;
	size: { width: number; height: number };
	limits: Limits;
};

export function runOld({ project, origin, selector, size, limits }: OldRun, sample: CompareCase, designPath: string, method: Method): Promise<Outcome> {
	const out = `${sample.id}-${method}`;
	const resultsDir = `${project}.design-diff/${out}/`;
	mkdirSync(project, { recursive: true });
	rmSync(resultsDir, { recursive: true, force: true });
	const figmaInputs: string[] = [];
	if (method === "figma" && sample.figma) {
		const metadata = toMetadataXml(sample.figma);
		const inputs = `${project}.design-diff/inputs/`;
		mkdirSync(inputs, { recursive: true });
		writeFileSync(`${inputs}${sample.id}.xml`, metadata.xml);
		writeFileSync(`${inputs}${sample.id}.texts.json`, JSON.stringify(metadata.texts));
		figmaInputs.push("--metadata", `.design-diff/inputs/${sample.id}.xml`, "--texts", `.design-diff/inputs/${sample.id}.texts.json`);
	}
	const args = [
		OLD_SCRIPT,
		"--url",
		`${origin}/${sample.id}/actual`,
		"--selector",
		selector,
		"--design",
		designPath,
		"--width",
		String(size.width),
		"--design-width",
		String(size.width),
		"--height",
		String(size.height),
		"--layout-tolerance",
		String(limits.offset),
		"--threshold",
		String(limits.pixelRatio),
		"--out",
		out,
		...figmaInputs,
	];
	return new Promise((resolve) => {
		execFile(process.execPath, args, { cwd: project }, (_error, _stdout, stderr) => {
			const summaryPath = `${resultsDir}summary.json`;
			if (!existsSync(summaryPath)) {
				resolve({ verdict: "error", pixelRatio: null, reports: [], error: stderr.trim() || "summary.json が書かれなかった" });
				return;
			}
			const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
			const read = (name: string) => JSON.parse(readFileSync(`${resultsDir}${name}`, "utf8")).results;
			const reports = method === "figma" ? oldLayoutReports(read("layout.json"), limits.offset) : oldEdgeReports(read("edges.json"));
			resolve({ verdict: summary.pass ? "pass" : "fail", pixelRatio: summary.diffRatio, reports });
		});
	});
}
