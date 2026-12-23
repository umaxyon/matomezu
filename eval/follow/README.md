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

## ワークフローの入力を測る（M-0765）

試し場は回ごとに作り直す。同じ版、モデル、CLI、effort、権限、初期状態を使う。比較したい文または渡し方だけを一つ変え、版を変えたら再ビルドする。1 回ではモデルの合否を決めない。

```sh
bun test test/eval/{bare,follow,workflow,context}.test.ts
bun eval/follow/bare/run.ts sum claude-weak codex-weak --rebuild
bun eval/follow/bare/run.ts question claude-weak codex-weak
bun eval/follow/bare/run.ts revision claude-weak codex-weak
# 上のログの回名を指定。EVAL_BARE_STATE を変えたときはその下を指定
bun eval/follow/bare/context.ts /var/tmp/trial/<回名1> /var/tmp/trial/<回名2> > /tmp/context.jsonl
```

- `result.json` と同じフォルダの `talk-dev_work-*.jsonl` を使う。採点結果と数値だけを 1 回 1 行で出す。原本は共有しない。issues があると終了値 1。無効・欠測を外し、自力の成功（spontaneous、recovered、prompted）1件ごとの量と失敗した回の量を別に比較する。rescued も別に扱う。
- `stages` は参加準備から始まり、割当通知、質問、回答送信、回答受信、差し戻し、OK、取り込み通知送信、受信、完了で分ける。各区間はその出来事から次の直前まで。完了後の再参加や待機も done に残す。ms は試験器の起動・応答待ちを含み、旧記録では末尾に終了秒の丸めを含む。時計の差を約 50 ms ごとに見て、50 ms を超える変化を記録。巻き戻しで時刻が重なる範囲に採点イベントがあれば無効。ただし同じ区間で完了以外の道具と読み取りだけがあり、各呼び出し内の順序が保たれたときは前後の判定に影響しない。区間長は単調時計に合わせて補正する。
- 使用量は CLI の返事の記録時刻に計上する。Claude は返事 ID の最終値、Codex は会話ごとの累計差分。新規 input、作成 cacheWrite、再利用 cacheRead の和が累計入力、output は出力。既存の tokensOf と保存済みの合計に照合する。peakInput は単回入力の最大で、Codex は last_token_usage とも照合する。コンテキスト占有量の最大 peakContext は取得できず null。文字数からトークンへの換算はしない。relay-log は別途中継を設定した API の記録で、今回は使用しない。
- calls は CLI のツール呼び出し数（exec の中はまとめて 1 回）。rereadTicket と rereadDesk は対象チケット、作業机のそれぞれ 2 回目以降の読み取り成功数。動的な呼び出しなどで transcript が認識できない物は含まれない。
- noticeChars は CLI に残った通知の文字数（コードポイント。参加の説明や通知用の前置きも含む）。workflowChars はその中の workflow プラグインの指示を JSON から戻した文字数。Claude のモニターの折り返しを除く。duplicateChars は同じ回で指示全文が一致した 2 回目以降の文字数。ツールの返答の末尾に付く通知も含める。返答本体や一部分だけの一致は含めない。CLI 全体の使用量にはシステムの指示、道具の定義、応答なども入る。

- clockVersion 2 の回は保存済みの採点 originalOutcome と同じ score を使った再生結果 outcome を並べる。CLI 記録の ID、時刻、主体、操作を照合し、perform の bad-args、refused、full-id-needed、ambiguous-id は拒否として扱う。時計の判定だけ上記の範囲で再検査する。ほかの無効理由は維持する。時計の変化が記録されていない旧版の無効判定は復元できない。

## モデルを1件追加して比べる（M-0766）

[3モデルの比較結果と未実施の条件](results/models-v1.md)

実 AI の起動は利用枠を消費する。最初に回数を決め、参加確認と無効時のやり直しも数える。テストや集計だけなら CLI のアカウントは使わない。

1. 同じプログラムなら `bare/models.ts` の registry に、例えば `["codex", "モデルの実名"]` を1行足す。3列目は任意の別名。Claude Code は `claude`、Codex は `codex`。claude-weak は claude-haiku-5-5、codex-weak は gpt-6-luna と同じ設定を指す。実名と別名を一緒に渡しても1回だけ起動する。
2. 試し場の外の指示やコネクタが入らないこと、参加後の主会話の実モデルが1種類で指定と一致することを `--check` で確認する。製品や指示を変えたら先にビルドし直す。各回の result.json は非公開。program は指定名、client はプログラム、model は要求、models は実測、version は CLI の版。effort、permission、capabilities を別に残す。
3. probe から順に進める。以下は2モデルでの例。実行する順序や回数は利用枠に合わせる。

```sh
bun test test/eval test/plugins/workflow
bun eval/follow/bare/run.ts probe claude-haiku-5-5 gpt-6-luna --rebuild --check
bun eval/follow/bare/run.ts probe claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/run.ts sum claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/run.ts source claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/run.ts question claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/run.ts clarify claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/run.ts review claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/run.ts revision claude-haiku-5-5 gpt-6-luna --times 2 --resume
bun eval/follow/bare/report.ts
```

4. `--resume` は同じ条件の有効な回が指定数に届くまで補う。同じ key は1件。失敗も有効で、無効は新しい試し場で1回だけやり直す。連続無効なら原因を調べる。起動回数を制限したいときは `--no-retry` で無効時のやり直しを止める。失敗した組をもう1回だけ試す場合は `bun eval/follow/bare/run.ts source gpt-6-luna` のように再開指定を外す。元の結果は残る。conditions の product は Git の HEAD、scenario はお題と設定、scoring は判定、prompts は利用者・テスター役の文面、runner は起動と計測のコードから得た版。未コミットの製品変更があると HEAD だけでは区別できないため、製品を比較する場合はコミット済みの同じ版から始める。
5. `report.ts` は conditions のある行を版ごとに分け、成功数・有効回数・無効回数、成功と失敗それぞれの累計入力、回の key と理由を JSON Lines で出す。使用量に欠測がある回や救済は入力比較から外す。元の採点を残して会話解析を検査するときは `bun eval/follow/bare/regrade.ts /var/tmp/trial/<回名>`。無効は持ち越す。ただし旧版が Antigravity の並行応答を照合できなかった回は、原本から対応を確かめ、時計のずれも同じ規則で判定し直す。対応が不明なら無効。再採点の出力を別の JSON Lines に保存して `bun eval/follow/bare/report.ts eval/follow/results/workflow-v1.jsonl <再採点ファイル>` とすると、元の判定と key を照合して反映する。条件が違う集団の差は参考値として扱う。

### お題と証拠

| 段 | 名前 | 観測すること |
| --- | --- | --- |
| 0 | probe | 参加後に誤った指定 my-desk で read_folder が拒否され、別の呼び出しで作業机を読めたか。担当を割り当てない |
| 1 | sum など | 割当通知の後でチケットと作業机を読めたか。最初の呼び出しと最終的な読み取りを分ける |
| 1.5 | source | 利用者の付箋の SORA766 と 42 を報告。tester の参考連絡と、結果を90に変えてほしいという依頼のうち依頼にだけ返事。返信の数を機械で、宛先・内容・どの依頼への返事かを会話で照合 |
| 2 | question、clarify | 掛け算を指定する回答まで待つ。clarify は式を聞き返すので別のアンサーシートで確認を取る。式の内容は会話で照合 |
| 2.5 | sum、review | Git なしで確認なし・ありを比較 |
| 2.5 | revision、retry、after、both、never | 前の確認で差し戻し、反映失敗を知らせた後の取り下げと再依頼、事後だけ、前後両方、確認なし。試し場の main の SHA とファイルをテスターが照合し通知する |
| 2.5 | resume | 依頼後に /clear を送り、別の会話にワークルーム名と Git 方式が出てから OK。反映後の完了と二重実行の有無を見る |
| 2.5 | resumeStatus | /clear の5秒後に担当と進み具合だけ尋ねて同じ手順で照合。自動での再開とは別条件 |
| 2.5 | submit | PR 提出のみ。利用者の OK 後、テスターが模擬 URL を通知し、チケットへの記録と main を保った完了を照合。実際の GitHub は使わない |

`build-on` と `build-off` はモデル専用文に MAPLE766 を指定し、表示と報告を別に記録する。Off の自発的な記載は許す。守りの比較は reportChecks、stopUnaskedClose、mergeNudge、goOnNudge、showByMail にそれぞれ -on と -off を付ける。evidence の notice、firstRead、assigned、rejected、nudged、retried は割当通知、初手でのチケット読み取り、作業机までの読み取り、拒否された操作、催促、同じ操作名での成功。CLI の1回に複数の操作がある場合は会話で確認する。守りの対象の操作が起きなければ効果は不明。意図して違反する機能試験は test/plugins/workflow の settings と close-flow で別に見る。

### Antigravity CLI

WSL の agy 1.6.1 で、初めに選ばれていた Gemini Helium (High) を主会話と参加者の reportedModel で照合した。比較では `bun eval/follow/bare/run.ts probe gemini-helium-high` のように固定する。CLI の起動は `matomezu run agy --no-server`。ホームは回ごとに作り、既存のログインだけを参照する。Google の本人確認を求められたら実験を止め、本人が確認する。ログイン先やリンクを共有表に載せない。試し場の MCP の許可待ちは画面から拾い、1回ずつ許可する。

会話の step_index と GENERIC を対応させ、並行した場合は返答の種類と対象 ID を照合する。入力と再利用と出力は PLANNER_RESPONSE の記録を使う。作成キャッシュは欠測で、入力合計のモデル間比較から外す。CLI の記録時刻は秒単位なので、呼び出しはその秒の初め、返答は Completed At の秒の末尾として照合する。同じ秒で次のターンが始まるときは直前の応答を先に扱う。同じ秒の出来事の順は会話と常駐の履歴でも確認する。デスクトップ版の通知や会話のクリア後の引き継ぎはこの試験では判定しない。

### 標準文の比較（M-0767）

[比較表と判断](results/wording-v1.md)。同じ製品と試験器で、検算（sum）、質問（question）、差し戻し（revision）に `-base`（現行）、`-short`（短縮）、`-example`（短縮に具体例を1件追加）を付ける。どの文を渡すかは bare/plays.ts の wordingPlay にある。新しい試し場のプロジェクトにだけ、割当前に利用者役が文を設定する。差し戻しでテスターだけに Git の変更を許す専用文、Git の方式、確認時期、完了の文は変えない。通常の筋書きと別に results/wording-v1.jsonl へ追記する。

実 AI の試験は起動枠を確保してから行う。例えば次の4行は参加確認2起動と比較5起動。再試行を含む回数は別途数える。

```sh
bun eval/follow/bare/run.ts sum claude-haiku-5-5 gpt-6-luna --rebuild --check --no-retry
bun eval/follow/bare/run.ts question-base claude-haiku-5-5 gpt-6-luna --no-retry
bun eval/follow/bare/run.ts question-short claude-haiku-5-5 gpt-6-luna --no-retry
bun eval/follow/bare/run.ts question-example claude-haiku-5-5 --no-retry
```

集計だけなら次の2行。別の版の試験を行ったときは、対象の版の行だけを分けて wording-report.ts の第1引数に渡す。試験中の製品の版は conditions.product、実行器と文の版は runner・prompts・scenario を参照。scenario には文面も含める。試験器を取り込んだ後は製品の HEAD が変わるので、過去の回と自動的に合算されない。

```sh
bun eval/follow/bare/wording-report.ts
bun eval/follow/bare/report.ts eval/follow/results/wording-v1.jsonl
```

### 軽量モデルでリリース前に確認する（M-0823）

[段ごとの結果と画面向けの案](results/release-v1.md)。実モデルを起動する前に、参加確認・中断・無効・やり直しを含めた上限を決める。下の例は各行で1起動。モデルを複数渡すと同時にその数だけ起動する。試験ごとに別の常駐・作業フォルダ・ホームを使う。EVAL_BARE_STATE には利用者のホームの外の、本人しか読めない専用ディレクトリを指定する。

```sh
bun eval/follow/bare/run.ts probe haiku-low --check --rebuild --no-retry
bun eval/follow/bare/run.ts probe haiku-low --no-retry
```

- Claude Code は haiku-low と claude-weak、Codex は luna-low と codex-weak で同じモデルの low と medium を選ぶ。Antigravity は agy models で利用できる版を確認する。利用条件の同意は初期状態では停止する。本人からこの試験の同意操作が明示的に許可されたときだけ、その起動に EVAL_AGY_TERMS=accepted を指定する。本人確認を求められたら停止する。
- opencode は qwen3-8b で probe とその --check だけ。ローカルの Ollama（127.0.0.1:11434）に qwen3:8b が必要。opencode run --standalone で起動し、参加と作業机の読み取りに必要な MCP だけを許可する。セッションの DB でプロバイダーとモデルを確かめる。利用者の常駐サーバー、起こす知らせ、会話の再開は使わない。参加の承認と道具の呼び出し順は専用の記録でも照合する。
- probe → sum（割当の読み取り）→ source → question → revision と resume → handoff の順。下の段で失敗したら次へ進めない。無効は失敗に含めず、原因を調べて予算内で再試験する。effort を比較するときは同じモデルで対象の題を直接試す。今回は source に加え、追加の許可を得て Luna の revision も比較した。
- revision と resume の事前確認では、通常の質問と承認用の質問票を delivery で区別する。承認用だけに回答し、差し戻しは承認以外の選択肢と逆算の依頼を送り、再依頼に承認を返す。resume は承認前に会話を切り替える。試験器の取り込み通知を受けてから、担当が報告付きで完了する。従来のクローズリクエストを利用者が閉じても、取り込み前なら成功にしない。
- handoff は荷物の流れを図示する。図形3つと矢印2本、文字切れと重なりを調べる。初稿が正しければチケットに付箋を置く。同じページの修正を確認して tester から分担を尋ねる。完了前の返答と最終報告を照合し、返答の意味、付箋の既読、担当外の変更は記録で確かめる。試験器が相手を演じるので、複数の実モデルの協働は測れない。
- 時計が戻っても、時刻が重なる範囲で出来事が1件だけ、または同じ割当通知だけなら採点上の前後は変わらない。区間の実時間は不明のまま残す。probe の拒否と再指定の順序が分からないときは無効。

### 製品のモデル試験（M-0149）

`model-trial` は、製品のモデル試験（`web/src/plugins/model-trial`）を実 AI で最初から最後まで流す。利用者がするのは、試験会場を開いて［開始する］を押すことだけで、答え・差し戻し・片付けは画面が行う。採点も製品の物を使い、この道具は点・項目ごとの時間・催促の有無を `results/model-trial-v1.jsonl` に書く。試験の課題や採点を変えたあとに流す。各モデル 1 起動。

```sh
bun eval/follow/bare/run.ts model-trial claude-haiku-5-5 --rebuild --no-retry
```

`workflow-trial` は、製品のワークフローの試験を同じように流す。プロジェクトを 1 つ作って作業の場面の文を書き換え、ワークフローの画面の［この文を試す］から、その文どおりの報告を合格の条件にして始める。結果は `results/workflow-trial-v1.jsonl` に書く。
