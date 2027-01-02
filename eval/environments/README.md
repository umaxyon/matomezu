# 環境を確かめる手順

AI のプログラムの環境（製品 × OS × デスクトップ版・端末版）を足すとき、参加・知らせ・退室などが動くかを、同じ順番と同じ合格の条件で確かめる手順と道具。M-0985 で作った。
製品の機能ではなく、開発の道具。このフォルダの中は規約の外。

## 段と合格の条件

| 段 | する事 | 合格の条件 |
|---|---|---|
| 1 準備 | ふだんの物と分けてアプリを起動する | 設定・会話・ポート・常駐が、どれも試しの場所だけを使っている |
| 2 文と返事 | 窓に文を打つ | 打った文と返事が、窓に正しく出る |
| 3 参加 | 窓に「参加して」と打ち、受け入れる | 参加者の一覧に出て、参加の文が AI に届く |
| 4 知らせ | 待機中に合言葉を送る | 窓に何も打たずに、60 秒以内に正しい返信が来る |
| 5 続き | クリア・要約・開き直しをする（要約は道具が製品の口で頼むことがある） | それぞれのあとに、もう一度 4 が通る。クリアでは参加が新しい会話へ移り、前の会話の操作は not-joined で断られる |
| 5 許可待ち | 会話のフォルダの外に書くコマンドを AI に頼み、窓に出た許可の問いに答える | 問いの間だけ参加者に許可待ちの印が付き、許したコマンドが動く。許す前には動かない |
| 6 退室 | 退室させる | 一覧から消え、そのあとの操作が not-joined で断られる |
| 7 本物のモデル | 3 と 4 を 1 回ずつ | 1 文の頼みだけで参加し、知らせに正しく返す（5 分まで待つ） |

- 公式サイトの一覧表（`site/environments.html`）に ✓ を付ける条件は、5 のほかが全部通ること。5 が落ちたら起票し、`docs/manual-checks.md` に制限として書く
- 段の結果には、合格・不合格のほかに 2 つある（製品ごとに `programs/` の `limits` に書く）
  - 未対応: matomezu がその製品で対応していないと分かっている段（Codex のデスクトップ版のクリア、Antigravity の端末版の許可待ち）。流して、落ちても不合格に数えない。通るようになったら、見張りが知らせる
  - 対象外: 流しても確かめにならない段（OpenCode・Grok Build・Muse Code の許可待ち）。流さない
- 許可待ちで見るのは、コマンドの許可だけ。Codex の MCP のツールの許可は確かめない
- この条件は、これから足す環境に使う。前に付けた ✓ は見直さない
- **2 と 3 の文は、必ず窓に打つ。** API で送ると、窓が動くかが分からない。窓を通さずに送ってよいのは、クリアと退室のあとに断られるかを見る所と、要約の頼みだけ
- 2〜6 は偽のモデルで流す。確かめられるのは配線（MCP・フック・知らせ）だけで、モデルが自分で参加の仕方を見つけられるかは 7 で見る
- モデル試験はこの手順に入れない。新しいモデルを試すときに 1 回だけする

## 道具で流す

今あるのは、WSL の、Claude Code の端末版（`claude-terminal`）・Codex の端末版（`codex-terminal`）・Grok Build の端末版（`grok-terminal`）・Muse Code の端末版（`muse-terminal`）・OpenCode の端末版（`opencode-terminal`）・Antigravity の端末版（`antigravity-terminal`）と、デスクトップ版の OpenCode（`opencode-desktop`）・Claude（`claude-desktop`）・Codex（`codex-desktop`）・Antigravity（`antigravity-desktop`）。Windows と Mac で流せる物は「GitHub での通し」に書く。

```sh
bun eval/environments/run.ts opencode-terminal                    # 1〜6 を偽のモデルで
bun eval/environments/run.ts opencode-terminal --model <モデル>   # 1 と 7 を本物のモデルで（今のモデルは opencode/deepseek-v4.1-flash-free。無料のままかを先に公式の頁で見る）
bun eval/environments/run.ts opencode-terminal --auto             # 人の代わりに、道具が窓に打つ（1〜3 分）
bun eval/environments/run.ts opencode-terminal --rebuild          # コミットする前の Go・アクションの直しを試すとき（アクションを変えたら、先に bun run build:engine）
```

- 要る物: Linux（WSL）、Go と bun、Claude Code・Codex・Grok Build・Muse Code・Antigravity（`agy`）の端末版と tmux、OpenCode の端末版（既定の置き場は `~/.opencode/bin/opencode`）と tmux、またはデスクトップ版の配布物（公式の配布元から取り、空のフォルダに広げる。AppImage は `--appimage-extract`、deb は `dpkg-deb -x`）
- 試しの常駐の実行ファイルは、コミットが変わると自動で作り直す
- デスクトップ版は、広げたフォルダを `EVAL_OPENCODE_DESKTOP`・`EVAL_CLAUDE_DESKTOP`・`EVAL_CODEX_DESKTOP`・`EVAL_ANTIGRAVITY_DESKTOP` で渡す（Codex だけは、渡さなければ `/usr/lib/chatgpt` の物を使う）。端末版の実行ファイルは `EVAL_ANTIGRAVITY`・`EVAL_CLAUDE`・`EVAL_CODEX`・`EVAL_GROK`・`EVAL_MUSE`・`EVAL_OPENCODE` で変えられる
- 道具が「▶ 人がする事」を出したら、その操作をする。受け入れ・退室・送信・判定は道具がする。人の操作は 20 分まで待つ
- 2 では、返事に出る合言葉を窓に打ち返す。字が崩れずに出ているかは人が見る
- 終わると結果の表が出る。`docs/manual-checks.md` に日付を付けて写す。記録は `~/.local/state/matomezu-env/runs/<回>/` に残る（`model.jsonl` が偽のモデルに届いた要求）
- 日本語の入力のソフトが無い WSL では、窓に文を貼り付けてよい（窓の入力欄から送っていれば、条件を満たす）
- OpenCode のデスクトップ版で「変更は保存されません」と出た回は、開き直した窓のタブが空になる。プラグインを有効にし直し、左上の会話の一覧から前の会話を開けば続けられる（M-1003）
- 途中でやめるときは、アプリを閉じてから道具を止める。残った物は、`MATOMEZU_HOME` がその回のフォルダを指すプロセスだけを止める

### 道具が窓に打つとき（--auto）

- 端末の画面を裏で開き（WSL は tmux。`EVAL_SCREEN=pty` を付けると、tmux の無い OS と同じ `tool/pty.ts`）、入力欄に打って送り、画面の字を読む。API では送らないので、窓が動くかも確かめになる
- 新しい版を、ふだんの物を更新せずに試すときは、配布物を一時フォルダに広げて、上の環境変数で渡す
- 落ちた段の画面は、その回のフォルダの `screen-<段>.txt` に残る。起動の画面の言葉が変わって落ちることもあるので、連携が壊れたと決める前に見る
- Codex と Grok Build は、クリアのあとも窓が前の会話を開いたままにする。前の会話が参加から外れたかは、窓を閉じてから「開き直しのあと」の段で見る
- 起動のときの問いは、名前を知っている物（Codex のフックの承認・Grok Build のフォルダの信頼・Muse Code の配色・Antigravity の配色と利用規約とフォルダの信頼）だけに答える。Antigravity の利用規約を進めてよいのは、使い捨てのホームに限る（ユーザーの決め）。知らない問いが出たら、そこで落ちる
- Muse Code は、matomezu からクリアを頼めないので、窓に /clear と打つ。人の打った文が無い会話は要約を断るので、先に一言打つ
- Antigravity は、端末版もデスクトップ版も、企業向けの口（Enterprise Gateway）の環境変数で偽のモデルにつなぐ。Google のサインインで使う形は確かめていない
- 色や並びなどの見た目は見ていない。初めて足す環境は、`--auto` なしで人が 1 回流す

#### デスクトップ版

- Linux で要る物: Xvfb・ffmpeg・libX11・libXtst。アプリが要る部品で WSL に無い物は、入れずに広げて、そのフォルダを `EVAL_LIBS` で渡せる
- Linux では、道具だけの画面（Xvfb）にアプリを開き、キーとマウスの操作を送る。利用者の画面には出ない。1 つずつ流す（並べるとメモリが足りなくなる）
- 窓の字は読めない。合言葉が崩れずに出ているかは、その回のフォルダの `window.png` を人か AI が見る。落ちた段の写しは `window-<番号>.png`
- Windows と Mac では、機械の画面にそのまま開く。アプリの画面の側の通信には、外へのつなぎを断つプロキシの環境変数が効かない。秘密の無い使い捨ての機械でだけ流す理由の 1 つ
- 押す場所は、決まった大きさの窓の中の位置で書いてある（`programs/` の `window`）。アプリの画面の並びが変わると落ちるので、連携が壊れたと決める前に写しを見る
- Claude は、公式のclaude.ai でない推論サーバーにつなぐ設定（3P）で偽のモデルにつなぐ。claude.ai のサインインで使う形は確かめていない
- Codex は、フックの承認を画面でなくアプリの Codex の app-server に頼む。画面からの承認は確かめていない。matomezu がクリアに対応していないので、「クリアのあと」は「未対応」と出る。Windows は、OpenAI が直に配る MSIX を、入れずに広げて起動する（Microsoft Store から入れた形は確かめていない）。窓を閉じても裏に残るので、メニューの終了のキーで終わらせる

### AI が窓に打つとき

- 人の代わりに AI が流し直すときも、文は窓の入力欄に打つ。初めの 1 回は人が流し、見た目を見る
- 端末版: 道具が出した tmux のソケットに `tmux -S <ソケット> send-keys` で打つ
- デスクトップ版: Xvfb の画面を立て、`DISPLAY` をそこに向け、`WAYLAND_DISPLAY` を外して道具を流す。XTEST で押して打ち、画面の写しで見る

### 気を付ける事

- 設定・会話・保管庫フォルダが試しの場所を指していないと、道具は起動しない。ふだんのアプリ・会話・常駐には触らない
- ふだんのサインインは使わない（設定のフォルダを分けるため）。`--model` には、サインインの要らないモデルを渡す。OpenCode のほかは偽のモデルだけで流す（本物のモデルはサインインが要る）
- 偽のモデルの回は、製品をこの機械の外につながせない（`tool/guard.ts` の `closed`）。機械が混んでいて設定を読み損ねると、OpenCode は無料の本物のモデルを選び、打った文とスキルの一覧を外に送ったことがある。起動に要る配布元だけは、環境ごとの `needs` に書いて通す
- OpenCode は、会話のフォルダの上のフォルダ（ふだんのホーム）にある個人のスキルも読む。設定の `permissions` で、matomezu の物だけをモデルに見せる
- 本物のモデルでは会話が外のサービスに送られる。会話のフォルダは空で、シェルとファイルのツールは禁止してある
- WSL のデスクトップ版では、フォルダを選ぶ画面を開かない。WSLg が固まり、WSL の再起動が要ったことがある（M-0936）

## 道具の無い環境

同じ段を、同じ条件で、手で流す。

- 偽のモデルに差し替えられない製品は、本物のモデルで 2〜6 を 1 回流し、7 は省く（3 を 1 文だけで頼むので、3 と 4 が 7 を兼ねる）。4 と 5 の返信は 5 分まで待つ
- 流す AI は、開発の常駐に参加している自分のワークルームから確かめる。受け入れと退室は、matomezu の画面で利用者がする

| 段 | 手での流し方 |
|---|---|
| 3 参加 | 窓に「matomezu のワークルームに参加して」と打ってもらい、試し用の名前のワークルームに受け入れてもらう。`list_workrooms` に出たら、その AI にワークルームの名前を聞く |
| 4 知らせ | 試しのワークルームへ `send_message` で「合言葉 ○○ を、send_message で自分に返して」と送り、返信が届くまでの時間を見る |
| 5 クリア | `send_message` で、1 回の `perform` に `@matomezu/workroom-note:note-line-add`（「クリアのあと、○○ に合言葉を返す」）と `@matomezu/base:refresh-request`（`mode` は `clear`）を並べて行うよう頼む。合言葉が新しい会話から届けば合格。窓で /clear や /new を打つのは別の道なので、代わりにしない |
| 5 要約・開き直し | 窓で製品の要約のコマンドを打つ・アプリを閉じて開き直して同じ会話を開く。そのあと 4 をもう一度する |
| 6 退室 | 利用者に画面で退室させてもらい、一覧から消えたかを見る |
| 5・6 の断り | 前の会話と退室させた会話の窓に「matomezu の read_folder で my-workdesk を読んで、返ってきた文をそのまま見せて」と打つ。not-joined と出れば合格 |

- 結果は、上の「段と合格の条件」と同じ段の並びで「段・結果・メモ」の表にし、版・OS・matomezu のコミット・モデルを添えて `docs/manual-checks.md` に書く
- 手で流すための、手元の Mac と Windows の試しの常駐は用意していない（GitHub での通しは、道具が作る）。開発の常駐につないだ確かめは 1 の条件を満たさないので、結果は記録してよいが、✓ は付けない。✓ を付けるのは、試しの常駐を作って 1 から流してから。開発の常駐で試すときは、新しいワークルームに受け入れる。設定をふだんの物と分けられないアプリでは、変える物と戻し方を先にユーザーに見せて OK をもらう

## 環境を足す

`programs/` に、`programs/program.ts` の `EnvProgram` の形（題・プラグインの入れ方・人がする事・版の読み方・起動の仕方）の物を 1 つ足し、`run.ts` の `PROGRAMS` に並べる。会話に文を送る口（`say`）と要約を頼む口（`compact`）は、製品に無ければ書かない（人が窓に打つ）。段と合格の条件は変えない。

デスクトップ版を GitHub で流すときは、ほかに次をする:

1. `window` に、押す場所を用意した OS（`on`）と、起動してから文を打てるまでの操作（`opened`）を書く。流しても確かめにならない段と、matomezu が未対応の段は `limits` に書く
2. `updates/runs.ts` の `APPS` に並べる。インストーラ（exe）なら、`updates/on-github.ts` の `SILENT` に、画面を出さずに入れる引数を足す。zip・nupkg・msix・dmg のほかの形なら、`takeApp` に広げ方を足す
3. 押す場所は、GitHub で流した不合格の回の写しを見て決める。Mac は、macOS の許可の問いが前に出て、打った字を取ることがある（`programs/codex.ts` の `answerMac`、`programs/antigravity.ts` の `opened`）

今の道具のままでは通らない所:

- Windows と Mac のデスクトップ版は、GitHub の使い捨ての機械でだけ流せる（利用者の画面に窓を出し、ふだんの窓にも打ててしまうため。手元では道具が断る）。押す場所を用意したのは、OpenCode・Claude・Codex・Antigravity の Windows・Mac だけ
- 偽のモデル（`tool/fake.ts`）は、OpenCode（chat/completions）・Claude Code（messages）・Codex（responses）・Grok Build（chat/completions）・Muse Code（responses）・Antigravity（chat/completions）の要求の形に頼る: 会話の id のヘッダ（Antigravity は system の文）・ツールの名前・要約と題名の依頼の見分け。ほかの製品では、ここも合わせる

## 新しい版の見回り

`updates/` は、AI のプログラムの新しい版を見に行き、配布物の中に、matomezu が頼っている名前（口・項目・画面の字）が残っているかを探す。起動はしない。M-1038 で作った。

- 毎日、GitHub Actions（`.github/workflows/ai-updates.yml`）が流し、結果を artifact に残す。手元の見張り（`scripts/ai-updates.ts`。テスターの `merge-results.ts` の中）が 1 時間ごとに読み、main_manager に知らせる
- 気づけるのは、名前が消えた事だけ。名前が同じで動きだけが変わった事には気づけない
- 前の回と版も名前の一覧も同じ物は、取り直さない
- 結果の表は、書庫のブック「AI の新しい版の見回り」にある。中身が変わると、見張りがテスターに書き直しを頼む（`.claude/tester.md` の「見回りの表」）
- 新しい版で通しを流すときは、`run.ts <名前> --auto --record` とする。結果が表の「通し」に出る（git の共通 dir の `merge-queue/ai-runs.json` に残り、次に見張りが読んだときに表の書き直しが頼まれる）。試しの回では `--record` を付けない
- 人が新しい版で動きを確かめたら、`updates/checked.json` のその id の版を書き直す（確かめた中身は `docs/manual-checks.md` に書く）。main に入ると、表の「人」と色が変わる

### GitHub での通し

`.github/workflows/ai-runs.yml` が、Claude Code・Codex・OpenCode・Grok Build・Muse Code・Antigravity の端末版と、デスクトップ版の一部（OpenCode・Claude・Codex・Antigravity の Windows・Mac）を、GitHub の標準の Windows と Mac の機械で `--auto` で流す。見回りが終わるたびに `updates/runs.ts` の `plan` が、新しい版が出た・つながりに関わる所（`LINKED`）が変わった・結果が無い、のどれかの環境だけを選ぶ。GitHub の画面から手で始めたら、全部を流す。

- 秘密もサインインも使わない。偽のモデルにつなぐ。配布物は、見回りと同じ公式の配布元（`updates/targets.ts` の `release`）から流すたびに取り、残さない。リポジトリは公開なので、残した物は誰でも見られる: 残すのは、合否（90 日）、段の表と画面の字、デスクトップ版の返事が出た所の窓の写し 1 枚（`window.png`）、不合格の回の試しの常駐とアプリの記録・窓の写しの全部（14 日。`updates/runs.ts` の `keeps`）、作った `matomezu` と前の合否の写し（次のジョブに渡すための 1 日）だけ
- 不合格なら同じ回で 1 度だけ流し直し、2 度目の結果を残す。不合格でもワークフローは成功で終わる。失敗で終わるのは、道具が動かず結果が無いときと、起動した物を止めきれなかったときで、その環境は次の日にまた流れる
- 手元の見張り（`scripts/ai-updates.ts`）が読み、表の「通し」に出す。手元の `--record` の結果とは、環境ごとに新しい方を採る。不合格と、新しい版が出て 3 日たっても結果が無い事は、main_manager に 1 回だけ知らせる
- 道具の合格だけでは、公式サイトの表の ✓ を付けない（窓の文字の見た目を人が見ていない）
- Windows の Muse Code は、始めに Windows のアカウントを作る許可を求めるので、コマンドと書き込みごと切って流す（`programs/muse.ts`）。閉じ込めの動きは確かめない。
- デスクトップ版にも試しのホームを渡す。配布物がインストーラだけの物（Windows の exe）は、画面を出さずにインストーラを動かし、結果に「アプリの入れ方」として出す
- デスクトップ版の押す場所は、画面の点で決めてある（`programs/` の `window`）。Linux と Windows は窓の大きさと場所を揃え、Mac は画面の大きさ（1024×768）が前提と違えば断る。アプリの見た目が変わると落ちるので、写し（`window-step-<番号>-click-<x>-<y>.png` は、その点を押す前の画面）を見て直す
- Mac の機械は、混むと 15 分で割り当てられずに取り消され、結果が出ない（その回は GitHub で失敗と表示される）。結果の無い環境は、次の日にまた流れる
- 流す環境を足すときは、`updates/runs.ts` の `EXES`（端末版）か `APPS`（デスクトップ版）に並べる

手元の Windows で流すときは、Windows 用の `matomezu`・`bun`・AI の配布物を短い名前の一時フォルダに置き、`EVAL_MATOMEZU`・`EVAL_MATOMEZU_COMMIT`・AI の実行ファイル（`EVAL_CLAUDE` など）・`EVAL_ENVIRONMENTS_STATE` を渡す（場所の名前が長いと、`matomezu run` のソケットを作れない）。

### 見回りを手元で流す

配布物は 1 つ 100〜750 MB。終わったら消す:

```sh
EVAL_7ZZ=<7zz> bun eval/environments/updates/check.ts --only codex-   # id の頭で絞る。--out <結果.json>・--before <前の結果.json>・--jobs <数>
```

`7zz` は 7-Zip の公式の配布物（25.01 で確かめた）。Ubuntu の 7zip は Grok の dmg を開けない。

| 結果 | 意味 | する事 |
|---|---|---|
| ok | 名前が全部在る | なし |
| missing | 名前が消えた | matomezu のその所（`targets.ts` の `file`）を、新しい版で実際に動かして確かめる。動くなら `targets.ts` からその名前を外す。動かなければ起票する |
| unreadable | 版か配布物を取れない・目当てのファイルが無い | 配布の形が変わったなら、`targets.ts` の `release` か `open` を直す |
| version | 版だけを見る（配布物を開けない） | 人が動かして確かめる |

- 知らせに「確かめた版だけで働く所がある」と出たら、新しい版でそこを確かめ、コードの版を直す
- 頼る名前を足すときの決まりは `conventions/workflow.md` の「テスト」。`targets.ts` に足す前に、今の版の配布物で見つかるかを見る（見つからない名前は書かない）。コードから名前が無くなれば `test/eval/updates.test.ts` が落ちる
