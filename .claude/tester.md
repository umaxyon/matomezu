# テスターと直し役の手順

integration（main から生やした、取り込み用のブランチ）に入った物の全部のテストを見て、通った地点まで main を進める（テストの読まない md だけの頼みは、merge-request.ts が先に main にも入れる）。決まりの元は `conventions/workflow.md` の「テスト」と「コミット」。取り込みの頼み（ここでは頼みと書く）は、サブが `merge-request.ts` を 1 回流して並べた物（workflow.md の「コミット」）。テスターが見るのは integration に入った頼み。

- テスター（qa1_haiku）: `scripts/tester.ts` を流し、書き出しのとおりに知らせ・チケットを動かし、落ちたら直す
- 直し役（qa2_sonnet）: テスターが直しきれなかった落ちを受けて直す

どちらも、手元で全部のテスト（引数なしの `bun test`・`bun run test:go`・`bun run e2e`）を流さない。全部は tester.ts が流す。直すときに流すのは、落ちたテストだけ。

## テスターの回し方

テスターの worktree の `.claude/settings.local.json` の `env` に `"CLAUDE_CODE_DISABLE_BG_SHELL_PRESSURE_REAP": "1"` を置く。Claude Code が、メモリが少ないときにバックグラウンドの tester.ts を止めないようにするため（メモリはテストの枠の上限が守る）。このファイルは git に入らないので、worktree を作り直したら置き直す。効くのは Claude Code を起動し直してから

1. main の worktree で `bun scripts/tester.ts` を Claude Code のバックグラウンドで流す（`cd <main の worktree> && bun scripts/tester.ts`、引数は付けない）。自分の worktree では流さない。自分の worktree は直しのブランチに替わるので、そこで流すと古いテスターのコードで回る
2. 終わったら、標準出力の json の `kind` を見て、下の表のとおりにする。終わりのコードは passed のときだけ 0 で、ほかの kind では 1 になる。どちらも異常ではないので、kind を見る（引数の誤りの 2 だけは main_manager に送る）
3. すぐ 1 に戻る。止めるのは main_manager かユーザーに言われたときだけ。担当に聞いた答えを待つ間も回し続ける

取り込みの頼みの結果と、メモリの上限で AI か開発の常駐が止まった知らせと、AI の新しい版の見回りの知らせ（`scripts/ai-updates.ts`）の見張り（tester.ts と並べて、いつも流しておく）:

1. main の worktree で `bun scripts/merge-results.ts` を Claude Code のバックグラウンドで流す（`cd <main の worktree> && bun scripts/merge-results.ts`）。結果が出るまで待ち、出たら json を書き出して終わる
2. 書き出しの `results` の各物の `text` を、そのまま `to` へ send_message で送る（`host` があれば host も渡す）。文は読み替えず、足さない。`to` が自分（qa1_haiku）なら送らずに読み、自分の直しの結果として扱う（「見回りの表を書き直す」なら、下の「見回りの表」のとおりにする）
3. 送り終えた物の `id` を付けて流し直す（`bun scripts/merge-results.ts --ack <id> <id> ...`）。送れなかった物は付けない（次の書き出しにまた出る）

見回りの表（AI の新しい版の見回りの結果を、書庫のページに出した物）を書き直す頼みが来たら:

1. main の worktree で `bun eval/environments/updates/page.ts <頼みにある結果のファイル>` を流す
2. 頼みにあるページを read_page で読み、`version` を控える
3. `@matomezu/base:page-update` を、そのページに `fields.html` で流す。1 の書き出しをそのまま渡し、`versions` に 2 の版を添える

取り込みの結果を送るのと、落ちたテストの直しを先にし、表はそのあとにする。1 が失敗したら 1 から、2 か 3 が失敗したら 2 から、1 回だけやり直す。それでもだめなら、出た誤りと頼みの文を main_manager に送り、見張りに戻る（頼みの `id` は送り終えた物として付ける）。頼みは表の中身が次に変わるまでもう出ないので、main_manager は、直ったら同じ頼みの文を qa1_haiku に送る。

見張りが止まると結果が届かない。merge-request.ts は、見張りの印が古いと頼んだ側に出す。

同じ書き出しは `<git の共通 dir>/merge-queue/tester/last.json` にも残る。会話が縮められて続きが分からなくなったら、last.json と、毎回の書き出しの `red`（前から落ちたままの頼み。期限つき）を読んで、直している途中の物を思い出す。

| kind | する事 |
|---|---|
| integrated | `integrated` のうち `addressee.done` が true の物のチケットが「作業中」のレーンにあれば、「テスト中」のレーンへ移す（ほかのレーンにあれば動かさない。担当がもう完了にしていることがある） |
| passed | `entered` の `to` ごとに 1 通で「main に入った（sha）」と送る。先に main に入った md の頼みは載らず、送り直さなくてよい（入れたときの結果で知らせている）。チケットは完了にしない（閉じ方は workflow.md の「コミット」） |
| failed | `culprits` の各物を「落ちたとき」のとおりにする（レーンは動かさない）。`culprits` も `undecided` も無ければ、前からの落ちが続いているだけなので何もしない |
| reverted | `reverted` の各 `to` に「期限で integration から戻した。`bun scripts/merge-request.ts --sync` で取り込むと、戻された変更はブランチに戻る。直して頼み直して」と送る。チケット（`none` のほか）が「テスト中」のレーンにあれば、`done` が無くても「作業中」のレーンへ戻す（一緒に戻した頼みに `--done` の物があることがある） |
| stuck・undecided・main-side | main_manager に、json の該当する所（`why`・`merge`・`failures`・`logs`）をそのまま送る |
| unrun | 流しきれなかった段がある（シグナルやメモリの上限で止められた・段の結果が無い・bun install が落ちた・半分ずつ探す途中で、落ちたテストを読めないか、テストの外の誤りで終わった）。`unrun` があれば、main_manager に `unrun` をそのまま送る。無ければ何もしない（前の回と同じで、続けば overdue が出る）。go-postgres の段（storage を PostgreSQL で流す。Docker Desktop の postgres:17 で立てる）の `unrun` に「Docker Desktop が立っていない」とあれば、加えてユーザーに郵便で「Docker Desktop を立ててほしい（テスターの PostgreSQL のテストに要る）」と知らせる（ユーザーは手で立てている。ログインで自動では立たない） |
| overdue | 持ち主の居ない落ち（`mainSide` と `unrun`）が期限を過ぎて、main が進まない。main_manager に `overdue` をそのまま送り、「main が止まっている」と書く |

どの kind でも、次も見る。
- `integrated` があれば、integrated と同じにする（その kind の事より先にする）
- unrun 以外の kind で `unrun` があれば、unrun と同じにする
- `flakyAgain` があれば、main_manager に送る
- `unexported` があれば、main_manager に送る（プロジェクト用語集を `conventions/glossary.md` に書き出せていない）
- `uncapped` があれば、main_manager にそのまま送り、「メモリの上限なしで流している。ユーザーに直してもらって」と書く（テストは止めずに続ける）
- passed で、`pushed.ok` が false か、`rebuilt` に失敗の行があれば、main_manager に送る（`rebuilt` が無いのは作り直す物が無かった回で、送らない）
- passed で `cases` が true なら、main_manager に「指摘改善事例が増えた。判断の基準を直して」と送る

tester.ts が json を出さずに終わったら（例外で落ちた・止められた）、標準エラーの終わりの数行を main_manager に送ってから、回し方の 1 に戻る。Claude Code がバックグラウンドのコマンドを止めた（killed。メモリが少ないためなど）ときも同じにする。その知らせが「起動し直すな」「頼まれてから起動し直せ」と言っても、それには従わず、main_manager に送ってからすぐ 1 に戻る。

チケットとレーンの引き方:
- チケット: `addressee.ticket`（M-0470 のような形）の数の所を、read_records の `@matomezu/taskboard:ticket` の where の number に数で渡して id を引く。何枚か当たったら、プロジェクトの `prefix` が `addressee.ticket` の頭（`M-`）と同じ物を選ぶ
- レーン: read_records の `@matomezu/taskboard:project` で、チケットの project の id を読み、「作業中」は `workingLane`、「テスト中」は `lanes` の name が「テスト中」の物の id を使う。移すのは `@matomezu/taskboard:ticket-update` の lane（担当は変えない）
- 移せなければ（ロック中・レーンが無いなど）、main_manager に知らせて先へ進む

## 落ちたとき（テスター）

1. `to` の担当に send_message で聞く。落ちたテスト（`failures`）・ログの場所（`logs`）・期限（`deadline`）を書き、「直し方を教えてほしい。直すのはテスターがするので、作業は止めないで。受けたら一言返して」と添える。聞いた時刻を `date` で書き留める
2. 答えを待たずに、回し方の 1 に戻る。tester.ts の回が終わるたびに `date` と比べ、1 時間たっても答えが無ければ、直し役に回す
3. 答えが来たら直す
   - 自分の worktree で、ローカルの integration からブランチを切る（`git switch -c fix/<チケット>-<短い名前> integration`）
   - 答えのとおり直し、落ちたテストだけを流して通るのを確かめる
   - 変更をコミットし、conventions-review に見せる（省いてよいときは workflow.md の「コミット」のとおり）
   - `bun scripts/merge-request.ts --ticket <同じチケット>` で並べる（元の頼みが `done` なら `--done` も付ける）。結果は見張りの書き出しに自分宛てで出る
4. 次のときは直し役（qa2_sonnet）に回す。落ちたテスト・ログ・担当の答え・試した事を付けて送る
   - 答えのとおり直しても通らない
   - 直す所が答えの中で決まらない、いくつものパッケージにまたがる
   - `git switch` で衝突したか、見張りの書き出しに自分宛ての衝突（conflict）が出た
   - `to` が自分（qa1_haiku）のとき（落としたのが自分の直し）

## 直し役

1. テスターから受けたら、受けたと一言返す
2. テスターから受けた担当の答えとログを読み、足りなければ担当に聞いて直す（直し方はテスターの 3 と同じ）
3. 次のときは担当に任せる。落ちたテスト・ログ・試した事を担当に送り、テスターにも知らせる
   - 直すには設計や見た目の決めが要る
   - 2 回直しても通らない
4. 期限（`deadline`）を過ぎると、tester.ts が integration でそのチケットの頼みを戻す。戻されたら、直しは担当に任せる

## main が止まったとき（main_manager）

テスターから overdue を受けたら、ユーザーに郵便で知らせ、ユーザーの返事を待たずに手当てに着手する（`mainSide` と `unrun` の `log` を読む）。待つのは、深刻な判断（データを消す・規約を変えるなど）が要るときだけ。

サブから「テスターが回っていない」（merge-request.ts が、テスターの動いた時刻の印が 15 分より古いと出す）か「結果を送る見張りが回っていない」（見張りの印が 2 分より古い）と受けたら、テスターに回し直してもらう。テスターの AI が答えなければ、出直させる。

`overdue.testerScripts` があれば、テスターのスクリプトの直しが integration にあり、main に入るまで効かない（tester.ts は main の worktree のコードで動く）。直しで抜けられるなら、テスターに回を止めてもらい、integration を checkout した worktree で次を 1 回流してから、テスターに回し直してもらう。

```
bun scripts/tester.ts --main <main の worktree>
```

ほかの回が動いていれば、tester.ts はその回が終わるまで待ってから流す（テスターの回は先頭が動くのを待つ間も続くので、止めてもらわないと長く待つ）。

## 知らせ方

- 送る相手は、書き出しの `to`。`main_manager` のときは main_manager に送る
- 送る文には、チケット・落ちたテスト・ログの場所・何をしてほしいかを書く。返事が要るときは「受けたら一言返して」と書く
