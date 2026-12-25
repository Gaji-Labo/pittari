## 検証

コードを変更したら `npm run check` を通す。

## Agent skills

### Issue tracker

Issues are tracked in this repo's GitHub Issues via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## 変更後の確認

`plugin/src` か `test/**/*.ts` を変えたら、`npm run check` が通るたびに、差分の mutation testing を流す。

```sh
npm run mutation -- --since "$(git merge-base <取り込み先> HEAD)" --include-test-changes --time-budget 60 --reporter agent
```

`<取り込み先>` は PR の base ブランチ（例: `origin/main`）。

`gaps` に出た変異は、コミットする前に次のどれかで片付ける。

- 振る舞いを確かめるテストを足す
- どんな入力でも結果が変わらない変異は、`npx mutator accept <key> --reason "<理由>"` で記録し、`mutator.accepted.json` をコミットする
- どちらにも当てはまらないものは、理由を添えて報告する

変異を検出するためだけに `plugin/src` を変えない。`Pending` が残ったら、もう一度流す。
