## 検証

コードを変更したら `npm run check` を通す。

## Agent skills

### Issue tracker

イシューはこのリポジトリの GitHub Issues で管理し、`gh` CLI で操作する。詳細は `docs/agents/issue-tracker.md`。

### Triage labels

既定の triage ラベル 5 つ（`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`）を使う。詳細は `docs/agents/triage-labels.md`。

### Domain docs

コンテキストは 1 つ（single-context）で、リポジトリ直下の `GLOSSARY.md` と `docs/adr/` を使う。詳細は `docs/agents/domain.md`。

## 変更後の確認

`plugin/src` か `test/**/*.ts` を変えたら、`npm run check` が通るたびに、差分の mutation testing を流す。

```sh
npm run mutation -- --since "$(git merge-base <取り込み先> HEAD)" --include-test-changes --skip-hangs --time-budget 60 --reporter agent
```

`<取り込み先>` は PR の base ブランチ（例: `origin/main`）。

`gaps` に出た変異は、コミットする前に次のどれかで片付ける。

- 振る舞いを確かめるテストを足す
- どんな入力でも結果が変わらない変異は、`npx mutator accept <key> --reason "<理由>"` で記録し、`mutator.accepted.json` をコミットする
- どちらにも当てはまらないものは、理由を添えて報告する

変異を検出するためだけに `plugin/src` を変えない。`Pending` が残ったら、もう一度流す。

PR を出す前に、時間制限を付けずに流し、`Pending` が 0 件になったことを確かめる。CI は変えた行の変異しか試さないので、変えたテストが通るコードの変異は、ここで確かめる。

```sh
npm run mutation -- --since "$(git merge-base <取り込み先> HEAD)" --include-test-changes --skip-hangs --reporter agent
```
