/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
	testRunner: "command",
	// Stryker のワーカーごとに node --test がテストファイルを並列で起動すると、同時に動くプロセスの数がコア数を大きく超え、ほかの作業ができないほど CPU を占める。
	// そのため、ワーカーの数はコアの半分に抑え、各ワーカーの中ではテストファイルを順番に流す
	concurrency: "50%",
	commandRunner: { command: 'node --test --test-concurrency=1 "test/*.test.mjs" "test/modules/*.test.mjs"' },
	// design-diff.mjs などの入口のスクリプトを確かめているのは e2e のテストだけだが、e2e は Chrome を起動して時間がかかるので commandRunner で流していない。
	// 入口のスクリプトに変異を入れても、その変異を確かめるテストが流れないまま Survived になるだけなので、変異を入れる対象から外す
	mutate: ["plugin/scripts/modules/**/*.mjs", "plugin/scripts/design-approval.mjs"],
};
