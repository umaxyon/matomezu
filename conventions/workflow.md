# 作業の進め方

## 決めてから作る

- 決まっていない操作や見た目は、作る前にユーザーに確かめる。選択肢を出すときは、何に使い、無いと何ができないかを先に書く
- 「理解を合わせたい」「触らない」と前置きされた問いには、説明だけを返して動かさない
- 作っている途中で残した細かな保留は、まとめてユーザーに渡す（勝手に決めない）。refactor-review が「聞かずに進めてよい」とした物は除く
- warning の文は、ユーザーに聞かずに、勧める案で決める
- プラグイン API には、プラグインの作り手に要りそうな物は出す方に倒す。新しく出すときと、出した物の引数を変えるときは、要るならユーザーに聞かずに行う。出さないと決めたときは、理由を添えてユーザーに聞く。出した名前を変える・消すときは、聞く。名前が用語集に無い新しい言葉になるときは「用語提案」のとおりにする
- 追加プラグインの定義が当たりうる台帳アセンブルの error を足すときと、その条件を強めるときは、ユーザーに聞く（前は組めた追加プラグインが、matomezu の版を上げただけで開けなくなる。プラグイン API の壊す変更に数え、版の上げ方は「プラグイン」の「プラグインどうしの関係」）。その error の番号の一覧は `test/rules/workflow.test.ts` に書く。足すときも消すときもその一覧を直し、わざと変えたと分かるようにする

## 用語提案

- 用語集の正は、プロジェクト「matomezu作成」のプロジェクト用語集（開発の常駐 5300）。`conventions/glossary.md` は、テスターのスクリプトがそこから integration に書き出す写しで、直接直さない
- 言葉を足す・直す・外すときと、使わない言葉を足すときは、案が固まってから、まとめて 1 回の用語提案（`@matomezu/project-glossary:term-propose`）で出す。同じ言葉をクエスチョンで別に聞かない。課題や規約の案を refactor-review か conventions-review に見せるときは、用語も一緒に渡し、意見を踏まえてから用語提案を出す。用語提案のためだけには起動しない
- 採用を待つ間も作業を進め、取り込みの頼みも出してよい。ただし、追加プラグインが使う名前（プラグイン API の名前・定義の id など）と保存する値は、採用されてから integration へ入れる。断られたか修正されたら、コードと規約をそれに合わせる
- 意味に、中に並ぶ物の列挙や動きを書かない（変わるたびに提案が要るため）。すでに書いてある行は、次に直すときに削る
- 開発の常駐 5300 に直接参加していない、別のホストの AI は、言葉を integration を持つホストの管理者に send_message で渡す。その管理者が用語提案で出し、結果を返す

## テスト

- 単体のテストは `test/` の下に、確かめる物の置き場で分けて置く。クレートの物は `test/<クレート>/`、プラグインの物は `test/plugins/<プラグインの置き場>/`（`web/src/plugins` と同じ並び。`base`・`items/line` など）、`scripts/` のスクリプトの物は `test/scripts/`。AI ごとの部品（`clients/<AI の名前>/`）の TS の物は `test/clients/<AI の名前>/`。`test/` の直下には全体を見張るテストだけを置き、規約を見張るテストは `test/rules/<規約の md の名前>.test.ts` に置く（テストが見張る）。単体のテストの手伝いのファイルは、使うテストの置き場に置く（いくつもの置き場で使う物は `test/` の直下。テストが見張る）。見本と同梱プラグインのテストは、「プラグイン」の「何をどこに置くか」「見本」のとおりそのプロジェクトの中に置く
- `eval/` の下（描き方の指針を比べる道具など、実験の道具）は規約の外。そのコードの単体のテストは `test/eval/` に置く（テストが見張る）
- 作業中と、integration（「コミット」）に入れる前は、直したものに関係するテストだけを流す（`bun test test/<置き場>/xxx.test.ts`・`go test ./internal/xxx -run Xxx`・`bunx playwright test e2e/xxx.spec.ts`）。全部のテストは流さない（引数なしの `bun test`・`bun run test`・`bun run test:go`・`bun run e2e` など）。テストを流すメモリの枠や上限を、手で（`systemd-run` などで）選んで流さない。枠と上限は scripts のスクリプトが選ぶ（どちらも Claude Code ではフックが断る）。型の確かめ（`bun run typecheck`）は、手で流してよい
- `internal/storage` を直したときは、`MATOMEZU_TEST_STORE=postgres` を付けても流す
- 全部のテストは、テスター（integration に入った物の全部のテストを見るワークルーム。手順は `.claude/tester.md`）が `scripts/tester.ts` で流す（「コミット」）
  - 単体: `bun run test`（`bun test ./test ./bundled-plugins`）
  - Go: `bun run test:go`（`go test ./...`）
  - Go（PostgreSQL）: `MATOMEZU_TEST_STORE=postgres go test ./internal/storage`（流すマシンに PostgreSQL のサーバーか Docker が要る。無ければ流しきれなかった段になる）
  - 型: `bun run typecheck`
  - lint: `bun run lint`
  - e2e: `bun run e2e`
- 速さは `bun run e2e:perf` で測る。ユーザーが指示したときだけ流す
- 全部のテストに入れない物（`bun run e2e:perf`・`MATOMEZU_TEST_LAN=1` の Go のテスト）は、package.json の命令（`bun run e2e:perf`・`MATOMEZU_TEST_LAN=1 bun run test:go -run Xxx` など）で流す。この命令は、テスターが全部のテストを流し終えるまで待ってから流れる（重なると e2e が揺れる）
- Safari は、Playwright の WebKit で代わりに確かめる（`bun run e2e:webkit`）。Mac で、ユーザーが指示したときだけ流し、全部のテストには入れない。落ちたテストは Mac で仕分け、WSL で確かめられないかもしれない直しは、integration へ入れる前に Mac でユーザーに伝える
- Chromium にしか無い機能を使う e2e のテストと、スクリーンショットを比べる e2e のテストには、tag の `@chromium` を付ける。WebKit では流さない（テストが見張る）
- ループバックの外に出る Go のテスト（本物の mDNS のマルチキャストなど）は、`MATOMEZU_TEST_LAN=1` のときだけ流す。関わる所を直したときは付けて流す
- OS の設定を変えるテスト（本物のファイアウォールの規則を変える・UAC を出すなど）は作らない。作り物を差して確かめる
- e2e は、画面をホストに通して確かめる
- e2e のテストは、ほかのテストが残した状態に頼らない。使うブックは、そのテストが用意の口で置く
- e2e は `web/src` の値を読まない（画面とホストの外から確かめる）。型は読んでよい。e2e が読む `test/` のファイルが読む物も含めて、テストが見張る
- e2e は、決まった時間だけ待って先へ進まない（`e2e/perf` は除く）。待つのは画面の様子が変わることにする（時間に頼る所は `e2e/helpers` の `afterFrames` か `page.clock`）。テストが見張る
- `bun test` の結果は末尾だけでなく、pass と fail の行を見る
- テストの用意（データを置く・消す・状態を覗く）のためだけの関数と、常駐の HTTP のパスは、置いてよい。「データを変える入口はアクションだけ」の決まりは、この用意に限って外してよい（クレートの読み込みの向きなど、ほかの決まりは外さない）。確かめたい操作そのものは、アクションと画面を通す
  - 関数は名前の終わりを `ForTest` に、HTTP のパスは `for-test` を含む名前にする
  - TS の物は `test/`・`e2e/` に置き、`web/src` には置かない。Go の物は `_test.go` か、ビルドタグ `e2e` のファイルに置き、本番の実行ファイルに入れない。本番のコードから呼ぶ所が要るときは、ビルドタグ `!e2e` のファイルに同じ名前の中身の無い関数を置き、本番のコードはそれを呼ぶだけにする
  - Go のテストが、ほかのパッケージが外に出していない（export していない）状態を読むだけのときは、その関数を本番のファイルに置いてよい（`_test.go` はほかのパッケージから見えないため）。名前の終わりは `ForTest` で、呼ぶのは `_test.go` だけ。読む値のために本番のコードに足す物は値を書き留めるだけにし、本番の動きを変えない（読むだけか・書き留めるだけかの見張りは無い）
  - Go の物を e2e の常駐と Go のテストの両方で使うときは、ビルドタグ `e2e` のファイルと `_test.go` に同じ中身で置く（Go のテストはタグを付けずに流す）
  - テスト（`test/`・`e2e/`・e2e の常駐を作るスクリプト）の外から使っていないこと、ビルドタグ `e2e` で組むのは e2e の常駐だけなこと、上の置き方を、テストが見張る

## ビルドと常駐

- ホストのエンジン（`web/src/engine`）か、それが読む物（「構造とクレート」の「クレート」の表の `engine` の行）を直したら `bun run build:engine` で `internal/engine/engine.js` を作り直す（テストが見張る）
- 同梱プラグインを直したら、`matomezu.json` の `version` を上げる（テストが見張る）
- 開発は `bun run dev`。Go の常駐を `.dev-home` で立て、`web/dist` を配る。ポートは `bun run dev --port <番号>` で選び、`.dev-home` が覚える。`bun run dev` は、その worktree の HEAD が動けば作り直す。main の worktree では回さない（5300 はテスターが作り直す）。コミットする前の Go の直しは起動し直して試す。開いているタブは読み直す
- Go の実行ファイルは `scripts/go-build.ts` で組み、`go build` を直に流さない（Mac の署名の識別子を付け直すため。「構造とクレート」の「常駐の入口とホストどうしのやり取り」）。テストが見張る
- 配る実行ファイルは、ビルドタグ `embed` で組む。開発のときだけ使う Go の物は、ビルドタグ `!embed` のファイルに置く。本番のコードから呼ぶ所が要るときは、同じフォルダのビルドタグ `embed` のファイルに、同じ名前の中身の無い物を置く。`embed` のファイルの物が `!embed` のファイルにもあることは、テストが見張る
- 配るフォントの版を変えたら `bun scripts/fonts.ts widths` で字の幅の表を作り直す（テストが見張る）
- アクションを足したら、常駐を作り直すまで（integration に入れば 5301、main に入れば 5300 が作り直す。手元の常駐は起動し直す）、画面からも AI からも使えない
- 常駐を止めるコマンドと立て直すコマンドは、別々に動かす
- integration（「コミット」）の常駐は、ポート 5301 で `bun scripts/integration-dev.ts` が立てる（立てる・立て直すのは main_manager）。ブックは 5300（main に付いていく開発の常駐）の写しで、5300 は触らない。ホストとペアリングの設定は 5301 では確かめられない
- ユーザーに見た目の確認を頼むときは、`bun scripts/integration-dev.ts --has <コミット>` で 5301 に入ったのを確かめてから、5301 を示す。見た目の確認は、main へ進める条件にしない
- 開発でも `clients/claude-code` を Claude Code のプラグインとして入れ、PATH から `.dev-home/matomezu`（Windows は `.dev-home/matomezu.exe`）を呼べるようにする（リンクを置くなど。プラグインは PATH の matomezu を呼ぶ。入れないか PATH に無いと、AI は参加を受け入れられても準備中のままになる）

## コミット

- main に入る道は 1 本で、どのコミットも integration（main から生やした、取り込み用のブランチ。テスターが全部のテストを通した地点まで main を進める）を通る。規約や md だけの直しも同じ。main のブランチにはコミットしない（フック `.githooks/pre-commit` が断る）。main_manager も、自分の worktree のブランチから merge-request.ts で入れる
- 作業は平行作業の worktree のブランチに積み、`bun scripts/merge-request.ts --ticket <チケット> [--done]` を流して integration へ入れる（1 回流して並べる物を取り込みの頼みと呼ぶ）。merge-request.ts は取り込みの頼みを並べたらすぐ終わり、並べた取り込みの頼みはあとで integration へ入る。入った・落ちたなどの結果は、頼んだワークルームへ、テスターが send_message で送る。チケットは 1 つの取り込みの頼みに 1 つで、無ければ `none`。そのチケットの最後の取り込みの頼みには `--done` を付ける（main に入ったら、テスターが担当に知らせる。チケットはレーンを移さず、閉じるまで作業中に置く）。取り込む前の承認と、閉じてよいかの確認は、プロジェクトのワークフローに従う。閉じてよいかは、main に入ったと知らされてから聞く。OK 済みなら、main に入ったと知らされてから担当が完了にする
- 並べた取り込みの頼みは、lint・typecheck・差分の届く単体のテスト・差分の Go のパッケージだけを確かめ、ぶつからなければ全部のテストを待たずに integration へ入る（テストの読まない md だけの差分は確かめを省く）。並べたら、結果を待たずに次の作業へ進んでよい。確かめで落ちたか衝突したと届いたら、そのブランチに戻り、`--sync` で integration を取り込み、直して流し直す。merge-request.ts が数えなかった落ち（テスターが受け持つ）は直さなくてよい。ほかの落ちは、自分の変更に関わらない揺れでも、原因を調べて直す。integration へ入れるのは、merge-request.ts で並べた取り込みの頼みと、テスターのスクリプト（revert と用語集の書き出し）だけで、手で fast-forward・マージ・push をしない。main のブランチを進める・push・開発の常駐（5300）の作り直しはテスターのスクリプトが行う
- テスターが、自分の取り込みの頼みで全部のテストが落ちたと知らせてきたら、直し方を答える。直すのはテスターで、難しければ直し役（テスターから受けて直すワークルーム）が直す。それでも無理なら担当が直す。そのとき取り込みの頼みは integration に入ったままで、期限も続くので、`--sync` で取り込み、直して同じチケットで頼む。落ちてから 2 時間か、上にほかのチケットの取り込みの頼みが 6 件積まれるまでに直らなければ、テスターが integration でそのチケットの取り込みの頼みを revert する。revert されたら、`--sync` で取り込む（戻された変更は、`--sync` が自分のブランチに戻し直す）。直してから頼み直す
- ほかのホストの AI と組んで作業するとき、integration へ入れるのは integration を持つホストだけで、そのホストの中は上の項目のとおりにする。どのホストが integration を持つか・ブランチの渡し方・push を誰がするかは、各ホストの管理者が send_message で決め、`.claude/cross-host-merge.md` に書く。integration を持たないホストの AI は、integration へ入れる merge-request.ts を流さず（`git fetch origin integration:integration` のあとの `--sync` は流す）、worktree のブランチにコミットしてそこに書かれたとおりに渡す（渡す前は、次の項目の流す前の確かめと同じ順に確かめる）。どのホストの AI も、merge-request.ts を流す前にこの md を読み、自分のホストが integration を持つかを確かめる。md に自分のホストが無いときは流さず、自分のホストの管理者に聞く
- merge-request.ts を流す前は、次の順に確かめる。1 変更を全部コミットする 2 `bun scripts/merge-request.ts --sync` で integration の最新を取り込む 3 テストを流す（「テスト」の作業中の決まり。差分がテストの読まない md だけなら省く） 4 conventions-review に見せる。3・4 のあとに直したら、直した分を流し直し、見せ直す
  - サブエージェント conventions-review（`.claude/agents/conventions-review.md`）で、変更が規約に違反していないかを確かめる。違反があれば直す。見せる物は、merge-request.ts を流す前の integration との差分
  - 見せる差分が md だけで、規約の md・AGENT.md・CLAUDE.md・`.claude/agents/` の定義・プラグインの手引き（`internal/plugin/GUIDE.md`）のどれも含まないときは、conventions-review を省く
- 区切りのコミットは頼まれなくてよい。push は頼まれたときだけ（merge-request.ts とテスターが入れた物は除く。ほかのホストの AI と組んでいるときは `.claude/cross-host-merge.md` に従う。リリースの git のタグは「リリース」）。捨てるかもしれない試みの戻る目印はタグ
- コミットのたびに、フック（`.githooks/pre-commit`）が、ステージした物に format を当ててから lint を流し、誤りがあればコミットを止める。format と lint は自分では流さず、止められたら lint の誤りだけを直す。フックは `git config core.hooksPath .githooks` で入れる（リポジトリに 1 回。全部の worktree に効く）
- AGENT.md の「利用者向けマニュアル」のとおりサブエージェント manual-creator（`.claude/agents/manual-creator.md`）が書き足した下書きは、書き足しを終えたらコミットする。返ってきた問いには答えるかユーザーに聞き、使い方の不備はユーザーに伝える
- メッセージは英語で、何をどう変えたかを書く。Co-Authored-By を付けない
- `docs/`（`docs/concept.md`・`docs/usecase.md` のほか）・`_old_docs/`・`tmp/` はコミットしない

## リリース

- リリースは、git のタグ `vX.Y.Z` で始まる。タグは、ユーザーに「出して」と言われた main_manager が `scripts/release.ts` で付けて push する。公開の npm への publish・GitHub Releases の作成・リリースの git のタグの push を手でしない。npm に出す前の GitHub の承認（environment `release`）はユーザーがし、AI はしない
- matomezu の版は、ユーザーが 1.0.0 にすると決めるまで `0.Y.Z` で、npm の dist-tag `latest` に出す。版の後ろに `-rc` などを付けない。版の数はユーザーが言い、言われなければ Z を 1 上げる。公開の npm に初めて出すのは、ユーザーが決めた初めての版からで、それまでは内部のレジストリ（Verdaccio）で試す
- リリースの本文は、版ごとに main_manager が書き、ユーザーが確かめた物だけを出す。版に入るチケット（`release.ts --draft`）のリリースノートの行を材料に、英語の段と日本語の段の下書きを自分のワーカーブックのマークダウンのページに書く。未記入のリリースノートの行があれば先に記入する。下書きへの OK と「出して」は別で、OK だけでは git のタグを付けない。初めての版の本文は、初めての版の紹介だけにする
- チケットのリリースノートの行はプロジェクトの言葉だけで書き、ほかの言語の訳を持たせない（英語はリリースの本文の下書きで書く）
