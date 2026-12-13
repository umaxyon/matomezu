# 描き方の指針を比べる道具

AI に図面を描かせるときの指針（プロンプト）を、AI のプログラム・モデル・effort をまたいで、同じお題と同じ数え方で比べる道具。M-0017 で作った。
製品の機能ではなく、開発の道具。実験の段階なので、このフォルダの中は規約の外。

## 回し方

```sh
bun eval/drawing/run.ts run <回す表の名前>   # plans/<名前>.json。記録に済んだ組は飛ばす（止まっても続きから）
bun eval/drawing/run.ts run <名前> --fresh   # 記録を見ずに全部回す
bun eval/drawing/run.ts run <名前> --rebuild # 試しの常駐の実行ファイルを作り直してから（Go やアクションを変えたあと）
bun eval/drawing/run.ts rescore              # 数え方を直したあと、残った図から数え直す
bun eval/drawing/run.ts sketch <鍵の頭>       # 描いた図の見取り図（数え方が見る外枠・字の所・線）を results/pages/*.svg に
bun eval/drawing/run.ts view                 # 試しの常駐を画面つきで立て、描いた物をブラウザで見る（出た URL を開く。Ctrl+C で止める）
bun eval/drawing/run.ts report               # 記録から比べる表を書き直す
bun eval/drawing/run.ts compare              # 比べる画面を立てる（出た URL を開く。Ctrl+C で止める。常駐は立てない）
bun eval/drawing/run.ts shoot                # 絵の無い回の絵を .home のブックから撮り、差し込んだ文の残っていない組を残す
bun eval/drawing/run.ts stale read-image     # read_image を呼んだ前の回（画面なしの常駐で絵が返らなかった）に回し直しの印を付ける
```

- 1 回ごとに 1 行が `results/runs.jsonl` に足され、終わると `results/report.md`（比べる表）が書き直される
- 1 回の持ち時間は 15 分（`EVAL_CELL_TIMEOUT_SEC` で変える）。使用量の上限に当たったら止めて、あとで同じコマンドで続きから回す
- 描いた図は、試しの常駐の保管庫フォルダ（`.home/`）に、1 回ごとに 1 冊のブックで残る。記録の `book`・`page` がその id。read_page の答えは `results/pages/` にも残し、`rescore` はそれを読む（ほかのマシンでも数え直せる）
- 差し込みの中身（指針の文）を直すと、済んだ組の鍵が変わり、回し直しになる（日本語の版 `ja` は鍵に入らない）
- 回ごとに、描いたページの絵を `results/images/`（git に入れない。`shoot` で撮り直せる）、AI に渡した頼みの文を `results/prompts/`、差し込んだ文を `results/injections/` に残す。比べる画面が読む
- 記録の行に `stale` の付いた回は、数えず、済んだ組にもしない（同じ plan を `run` すると、その組だけ回し直す）
- 差し替えの指針が actions に載ったかを毎回確かめ、載らなければ止まる

## 何が起きるか

1. 開発版（ビルドタグ e2e）の matomezu を `.cache/matomezu` に作り、保管庫フォルダ `.home/` で立てる（試しの常駐）。いつもの常駐・開発の常駐には触らない
2. 組ごとに、空の図面のページを持つブックを作り、ストラテジの差し込みを当てる（ページのタイプの指針は `.cache/guides.json` に書き、試しの常駐が actions のたびに読む。開発版だけの口 `MATOMEZU_DEV_GUIDES`）
3. AI のプログラムを画面なしで起動する。リポジトリの外の空のフォルダから、利用者の設定・記憶・フック・ほかの MCP を読まず、試しの常駐だけを向く MCP で。起動の前に、その MCP が試しの常駐に届くかを確かめ、届かなければ止まる
4. AI の参加は、道具が利用者として受け入れる（試しの常駐だけで。2026-12-12 にユーザーが認めた）
5. AI が終えたら、描いたページを読んで数える（`eval/drawing/tool/score.ts`）。AI の自己報告は使わない

## 数える物（report.md の列）

| 列 | 意味 | 良い向き |
|---|---|---|
| 全文を取った | actions で図面のタイプの全文（指針はここ）を取った回 / 回数 | - |
| 差し込み・製品から届く | 差し込みの中身のハッシュと、製品から届く所だけか（× は頼みの文の前後など、比べるときだけの所） | - |
| overlaps / truncated | read_page の重なり・文字の切れの件数 | 少ない |
| crossings | 線どうしの交わり | 少ない |
| crossesBox | 線が自分の端でない箱を横切る（read_page の overlaps の crosses-shape） | 少ない |
| edgeRuns | 線が自分の端でない箱の縁に沿って走る（edge-run） | 少ない |
| endText | 線が自分の端の箱（とそれを含む箱）の字の上を通る（over-end-text） | 少ない |
| reenters | 線が自分の端の箱から出たあと、また中を通る | 少ない |
| typeOk | お題の合うタイプ（types）を選んだか。タイプを選ばせないお題はいつも 1 | 多い |
| words / linesOk / nestOk | お題の答えのキー（言葉・線・内包）を満たした割合 | 多い |
| paperUse | 形の外枠が紙に占める割合 | 多い |

数は「平均 / 最悪」。crossings・sameRuns は製品の並べ方の点数、crossesBox・edgeRuns・endText は read_page の overlaps と同じ判定で、線と箱の組を数える。

## 画面で見る

`compare` で比べる画面を立てる。比べ（plan）とお題を選ぶと、行が AI の組（プログラム・モデル・effort・モード）、列がストラテジの表に、回ごとの絵が全部の回の分並ぶ。

- 回を押すと、右に、AI に渡した頼みの文・差し込んだ指針の文（日本語。「指針を英語で」で AI に渡した英語）・AI の動き（呼んだツール・全文を読んだタイプ・最後の答え）・数えた結果が出る。頼みの文を残す前の回は、お題の頼みだけを出す
- 「見取り図を重ねる」で、数え方が見る外枠・字の所・線を絵に重ねる
- 2 つの回に印を付けて「並べて比べる」で、大きな絵と指示を左右に並べる

`view` で、試しの常駐を画面つきで立てる。書庫のドキュメントの日付のフォルダに、回ごとのブックが「プログラム モデル effort / ストラテジ / お題 #回」の名前で並ぶ。いつもの常駐・開発の常駐には写さない。

## 足し方

- **モデル・effort を足す**: 回す表の `programs` に `{ "program": "claude", "model": "<モデル>", "effort": "<low|medium|high>" }` を足す。モデルの名前はそのプログラムの `--model`（`-m`）に渡る物
- **ストラテジを足す**: `strategies/<名前>.ts` に `Strategy` を書く。`inject(cell)` が、回す 1 回（プログラム・モデル・effort・モード・お題）を見て、差し込み `{ point, text }` の並びを返す。モデルやモードで選び分ける見本は `guide-v1-by-model.ts`
- 図面のタイプの全文と目次の指針は、差し込まない回には空で書く（製品の図面のタイプが指針を持っていても消し、差し込んだ物だけを比べる。製品の指針と比べるには、その文を差し込むストラテジを作る）
- **差し込む所を足す**: `eval/drawing/tool/strategy.ts` の `POINTS` と `applyInjections` に足す（今は、ページのタイプの全文・目次・頼みの文の前・後）
- **指針の版を足す**: `guides/<版>.en.md`（AI に渡す英語）と `guides/<版>.ja.md`（評価のための日本語）を並べて置く。ストラテジは差し込みの `ja` に日本語の版を添える（`guideJa`。比べる画面が出す）
- **お題を足す**: `subjects/<id>.json`。`types`（合うページのタイプの id の並び）を書くと、道具はページを用意せず、AI が空のブックにページを足すところから任せる（タイプの選び方を比べる。線と内包は、形を置くタイプのページだけ数える）。書かなければ、空の図面のページを用意してそこに描かせる。`set` は `tune`（指針を直すのに使う）か `check`（確かめるだけ。これに合わせて指針を直さない）。作例と重ならない題材にする
- **AI のプログラムを足す**: `eval/drawing/tool/programs.ts` の `PROGRAMS` に、起動のコマンド（画面なし・利用者の設定を読まない・MCP は渡されたラッパーだけ）と、出力から呼んだツール・使用量を読む関数を足す。セッション id をフックで結ぶプログラムは `addsSession: true`

## 分かっている事

- matomezu の MCP は、作業フォルダが matomezu のリポジトリの中だと開発の常駐へ切り替わる（Codex は入れた場所でも）。道具はラッパーで、作業フォルダ・`CLAUDE_PROJECT_DIR`・`CODEX_HOME` を外してから起動する
- Codex は `~/.codex/AGENTS.md` を読む（`--ignore-user-config` でも）。今は「日本語で回答する」程度
- Claude Code はセッション id をフックで結ぶので、道具は MCP の呼び出しに `_meta.sessionId` を添える（`mcp-proxy.ts`）
