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

`plugin/src` か `test/**/*.ts` を変えたら、PR を出す前に 1 回、変えた行を対象に mutation testing を流す。変更のたびには流さない。

```sh
npm run mutation -- --since "$(git merge-base <取り込み先> HEAD)" --skip-hangs --reporter agent
```

`<取り込み先>` は PR の base ブランチ（例: `origin/main`）。

既存のテストを消したか書き換えたときは、上のコマンドの対象を次のように広げる。テストが弱くなったことは、変えた行を対象にするだけでは見つからないことがある。

- テストの一部を変えたとき: `--include-test-changes` を足す
- テストファイルごと消したとき: `--since` を外し、そのテストが確かめていたファイルを `--include <ファイル>` で指定する

`gaps` に出た変異は、PR を出す前に次のどれかで片付ける。対象を広げたときは、今回の変更より前から検出できなかった変異は片付けなくてよい。

- 振る舞いを確かめるテストを足す
- どんな入力でも結果が変わらない変異は、`npx mutator accept <key> --reason "<理由>"` で記録し、`mutator.accepted.json` をコミットする
- どちらにも当てはまらないものは、理由を添えて報告する

変異を検出するためだけに `plugin/src` を変えない。
