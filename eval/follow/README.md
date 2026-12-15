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
