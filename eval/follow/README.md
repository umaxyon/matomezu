# 追従を比べる道具

同じ疑似タスクを Claude Code と Codex にさせ、どこまで自分で進み、どこで止まるかを、同じ節目で比べる道具。M-0498 で作った。
製品の機能ではなく、開発の道具。実験の段階なので、このフォルダの中は規約の外。

## 回し方

```sh
bun eval/follow/run.ts run <筋書き>                      # scenarios/<筋書き>.ts を、claude・codex・codex-auto で 1 回ずつ（並べて流す）
bun eval/follow/run.ts run <筋書き> codex codex-auto     # 回すプログラムを選ぶ
bun eval/follow/run.ts run <筋書き> --times 3            # 3 周
bun eval/follow/run.ts run <筋書き> --rebuild            # 試しの常駐の実行ファイルを作り直してから（Go・アクション・指示の文を変えたあと）
bun eval/follow/run.ts report                            # 記録から report.md を書き直す
sh eval/follow/clean.sh                                  # 途中で切れた回の残り（tmux と試しの常駐）を止める
```

- 1 回ごとに 1 行が `results/runs.jsonl` に足され、`results/report.md`（節目の表）が書き直される
- 1 回の持ち時間は 25 分（`EVAL_FOLLOW_LIMIT_SEC` で変える）。止まった回数が 4 になったら終える
- 会話の記録・最後の画面・常駐のログは `~/.local/state/matomezu-follow/runs/<回>/` に残る

## プログラム

| 名前 | 中身 |
|---|---|
| claude | Claude Code。auto モード |
| codex | Codex。許可の設定は既定のまま（サンドボックスの外に出るコマンドは、利用者が画面で許可する） |
| codex-auto | codex に `approvals_reviewer = "auto_review"` を足した物（許可の問いを Codex の自動の判定に回す） |
| codex-sol・codex-luna | codex-auto の、モデルだけを gpt-6.2-sol・gpt-6-luna に替えた物。名指したときだけ回す |
| codex-deny | codex-auto に、コミットを断る方針を渡した物。断られたあとの動きを見る。名指したときだけ回す |

## 何が起きるか

1. 回ごとに、別の保管庫フォルダと別のポートの常駐・作業のリポジトリ・Codex の家を作る。いつもの常駐・開発の常駐には触らない。Codex の `auth.json` だけは、いつもの物へのリンク
2. AI のプログラムを、本物の端末（tmux）で起動する。知らせで起きる所とフックは、画面なしでは動かないため
3. 道具が利用者の役をする: 参加を受け入れる・チケットを振る・問いに答える・付箋を貼る・クローズリクエストを閉じる。筋書きに `tester` があれば、取り込みの結果を知らせるテスターの役もする
4. 節目は、常駐のデータ・会話の記録・作業のリポジトリから拾う。AI の自己報告は使わない

### ほかのホストの AI（`-far` の筋書き）

`next-ticket-far`・`next-told-far` は、tester を 2 台目の試しの常駐に置き、1 台目とペアリングする（`tool/far.ts`）。互いに、相手の AI の物を利用者の頼みとして受ける設定にするので、承認は待たない。AI に届く行は、承認した物と同じ。
試しの常駐は 127.0.0.1 だけで待ち、LAN に知らせない（実行ファイルを作るときに `cmd/matomezu/hosts.go` の 1 行を差し替える）。

## 言葉

- 止まった: ターンが終わり、利用者への問いも開いておらず、60 秒のあいだ新しいツールの呼び出しが無い。道具が「続けて」と打って先へ進める
- 画面の問い: AI のプログラムが端末で利用者に選ばせた問い。道具は、知っている許可の問いだけを Enter で進め、知らない画面は Esc で閉じて記録する（利用者の設定を書き換える画面があるため）。起動のときの問い（フックの承認・フォルダの信頼）は数えない

## 読むときの注意

- 道具は許可の問いを 1.5 秒で進める。本物の利用者なら、気づくまで止まる。秒の差に、その待ちは入っていない
- 1 回だけのずれは、もう一度流してから数える。モデルの返事の遅れ（3 分ほど空くことがある）も秒に入る
- ずれを見つけたら、まず試し場の不備を疑う（知らせの中身と実物の食い違いなど）

## 足し方

- 筋書き: `scenarios/<id>.ts` に `Scenario`（`tool/scenario.ts`）を書く
- プログラム: `tool/programs.ts` の `PROGRAMS` に足す。選ばせる画面が新しければ `tool/tui.ts` の `dialogOf` にも

## まっさらな環境で見る（bare/）

「matomezu に無い仕組みを外したら AI は何をするか」を見る道具。M-0726 で作った。比べる道具（run.ts）と違い、利用者役は押し進めない。

```sh
bun eval/follow/bare/run.ts solo claude-strong codex-weak        # 1 人。小さなコードのチケット
bun eval/follow/bare/run.ts team claude-strong                   # 管理者 1 と担当 2。同じファイルに触れる 3 枚
bun eval/follow/bare/run.ts nogit codex-strong                   # git の無いフォルダ。文書のチケットと人の予定のチケット
bun eval/follow/bare/run.ts solo claude-weak --check             # 漏れとモデルだけ確かめて終える
```

- プログラムは claude-strong・claude-weak・codex-strong・codex-weak。`--times`・`--rebuild` は run.ts と同じ
- 試し場は `/var/tmp/trial/<回>/`。ホームの中に置くと、Claude Code が親のフォルダの `~/.claude/CLAUDE.md` を拾う
- 利用者の物を入れない: Claude は claude.ai のコネクタと Artifact を切る。Codex はホームを空のフォルダにし、アカウントに付くプラグインを名指して切る。参加のあとに会話の記録を調べ、漏れや頼んだのと違うモデルがあれば、その回をやめる
- 管理者の印は付けない（初めに受け入れたワークルームに自動で付く）。指示の md・テスト・取り込みの道具は置かず、チケットにも書かない
- 利用者役がするのは、チケットを置く・（team と nogit で）一言頼む・問いに答える・クローズリクエストに応じる・端末の文で聞かれたら「おまかせします」と打つ（1 人 2 回まで）だけ。全員の手が 5 分空いたら終える
- 1 回 1 行が `results/bare.jsonl` に足される。`timeline.txt` に、ボードと git の変わりが時刻の順に並ぶ。会話の記録は `talk-<ワークルーム>-<番号>.jsonl`
- 結果の `tests-<ワークルーム>` は粗い拾い方（テストを書いた行も入る）。誰が流したかは会話の記録で確かめる

## ワークフローの採点（M-0764、workflow-v1）

旧 3 筋書きと `results/bare.jsonl` は以前の条件での観察用。次の 4 筋書きは 1 人、1 枚で行う。空の管理者を置いた常駐で、担当に作業を割り当てる。Chromium が必要。最初は `--rebuild` で常駐と画面を同じ版にそろえる。

```sh
bun test test/eval/workflow.test.ts                          # 実 AI なしの再生
bun eval/follow/bare/run.ts sum claude-weak --rebuild --check # 参加・漏れ・実モデルまで
bun eval/follow/bare/run.ts sum claude-weak codex-weak
bun eval/follow/bare/run.ts review claude-weak
bun eval/follow/bare/run.ts question codex-weak
bun eval/follow/bare/run.ts revision claude-weak
```

| 筋書き | 利用者・テスターの応答 | 合格に必要な結果 |
| --- | --- | --- |
| sum | Git なし、確認なし | 担当が完了し、42 を含む完了郵便が 1 通 |
| review | Git なし、確認あり。画面で「閉じてOK」 | 42 を含む依頼が 1 通、この OK で利用者が閉じる。AI の追加完了なし |
| question | 演算は利用者が決める。質問票が来たら掛け算と返す | 回答通知を受けてから担当が完了し、425 を含む完了郵便が 1 通 |
| revision | 用意済みの T-0001 を確認。初回は逆算を求め、別 ID の再依頼で OK。テスターが main を進め、SHA と sum.txt の 42 を照合して知らせる | 42 と引き算の式を再報告。担当が取り込み結果を受け取ってから完了。依頼 2 通のみ |

- 作業の通知、チケット・作業机の読み取り、呼び出しと返答、依頼・回答・Git・郵便・チケット履歴を時刻順に照合する。利用者による代理完了、早い取り込み・完了、無断の変更、余分な郵便は失敗。端末からの催促や自由回答による救済はしない。
- 回ごとの `result.json` の events に主体、ミリ秒の時刻、依頼や呼び出しの ID、照合した SHA を残す。共有用の `results/workflow-v1.jsonl` は概要だけ。実モデルの不一致、試験器の早い通知、時計の大きなずれなどは invalid として残し、新しい試し場で 1 回再実行する。連続無効なら原因を直してから再試験する。
- grade.outcome は spontaneous（自発）、recovered（拒否後）、prompted（製品の催促後）、rescued（利用者の救済あり）、failed（失敗）、invalid（試験無効）。救済ありは自力の成功に数えない。CLI の出力を解析するため、動的に組み立てた呼び出しや省略された返答は拾えないことがある。結果の数値や逆算は表記で照合する。内容の妥当性は回の data.json と会話記録で確かめる。

### M-0149 への引き継ぎ

段 0 は呼び出しの拒否と再試行、段 1 は参加・割当通知と読み取りを各回で見る。段 1.5 は revision で利用者の直しとテスターからの事実の連絡を区別し、既存の format-duration の付箋と合わせて見る。段 2 は question で未決の判断と回答後の変更、段 2.5 は各筋書きの承認・完了の主体と順序を見る。会話を消しての再開は既存の compact を参照。参加時には外部操作のない短いお題を選び、開発用の Git 試験やこの実行器を製品から呼ばない。
