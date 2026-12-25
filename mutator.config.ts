import { defineConfig } from "@mizchi/mutator";

export default defineConfig({
	include: ["plugin/src/**/*.ts"],
	concurrency: 1,
	maxWorkers: 2,
});
