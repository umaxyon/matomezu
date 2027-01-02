# 手で確かめる項目

自動テストで確かめられず、本物の AI のプログラム・OS・LAN か、人の目で見比べるのが要る物の確認項目と、今できている事の表。
matomezu だけでは解けず、利用者の対応や設定が要る事と、その推奨設定も載せる。
AI のプログラムや OS・LAN での動きを変える課題は、同じコミットでこの表を直す。

## AI のプログラム

マスの値:
- できる: 部品にその仕組みがある（コードで確かめた）。本物の AI のプログラムで確かめたら、注に日付と版を足す
- できない: 部品にその仕組みが無い
- 未確認: コードからは決まらない（AI のプログラムやモデルの動きに頼る）
- 部品なし: リポジトリにその AI のプログラムの部品が無い
- —: 当たらない（その前の仕組みが無い）

| 確認項目 | Claude Code | Codex | opencode | Antigravity | Grok Build | Muse Code（WSL 端末、下記 M-1008・M-1011・M-1021。Windows は下記 M-1013、macOS は下記 M-1012） |
|---|---|---|---|---|---|---|
| 参加できる（join で参加し、フックが参加を伝える） | できる。スキル join と、UserPromptSubmit のフック（hook prompt）が参加の文を渡す | できる。スキル matomezu-join と、UserPromptSubmit のフック（hook prompt） | できる。プラグインが MCP を足し、join はその MCP で（MCP の道具は execute にまとまり、モデルはコードの中から呼ぶ。そのフォルダの最初のターンから呼べる。M-0087。M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデルで確かめた。v2.6.7 の一覧は matomezu の名前だけで、道具はモデルが search で探す。本物のモデルでも、「参加して」と頼む 1 文だけで探して参加できた。M-0940。2026-12-27、macOS 27.2.1 の opencode v2.6.7（端末版とデスクトップ版）、DeepSeek V4.1 Flash 1214 Free。shell や read などのツールは禁止して試した）。ターンの始まりのフック（session.hook("prompt")）が参加の文を渡す。join のスキルは無い。Windows の端末版・デスクトップ版と WSL のデスクトップ版の結果は下の節 | できる（M-0756 で確かめた）。MCP（antigravity mcp）は呼び出しの _meta の一番上の会話の id（root_conversation_id）で会話を名乗り、サブエージェントからの呼び出しも親の参加者として数える。ターンの頭のモデルの呼び出しの前（PreInvocation の invocationNum が 0）に hook prompt が、参加を伝える文を injectSteps の systemMessage で会話に足す。プラグインの MCP はサーバー名 matomezu_matomezu で、モデルは call_mcp_tool（ServerName・ToolName・Arguments）で呼ぶ。CLI でもデスクトップ版でも、MCP 公開ツールを呼ぶたびに許可の画面が出る。matomezu plugin install antigravity が、端末で訊いてから、両方が読む ~/.gemini/config/config.json の userSettings.globalPermissionGrants.allow に mcp(matomezu_matomezu/<MCP 公開ツールの名前>) を足し、matomezu plugin remove が消す（M-0779。agy 1.6.1 と WSL のハブ 2.42.0 で、この許可だけで両方が訊かずに呼ぶこと、動いているハブに起動し直さずに効くこと、そのあとハブが許可を書いても残ることを確かめた。CLI の設定 ~/.gemini/antigravity-cli/settings.json の permissions.allow は CLI にだけ効く。プラグインの PreToolUse のフックが allow と答えても、どちらも許可を求めた。アプリと同時に書いたときと、Windows・macOS のデスクトップ版は未確認）。デスクトップ版（WSL のハブの language_server 2.42.0）でも、同じプラグインのフックと MCP が CLI と同じ入力で動いた（M-0756 で確かめた）。デスクトップ版のフックの cwd は、会話の作業用のフォルダ（~/.gemini/antigravity/brain/<会話>/scratch） | できる（M-0858。2026-12-24 に WSL の Grok 2.0.25 で、プラグインの形で確かめた）。MCP には会話の id が来ないので、PreToolUse（MCP 公開ツールだけ。hook call、failClosed）が引数に会話の id を足し、MCP（grok mcp）が抜き取る。足されていない呼び出しは断り、フォルダの信頼（/hooks-trust）と開き直しを伝える。参加の文は、ツールのあとかターンの終わりのフックで渡す（会話とターンの始まりのフックでは渡せない）。matomezu run の外と 1 回だけの起動（-p）からの join は断る。Windows でも同じ（2026-12-24、端末の Grok 1.0.116）。デスクトップ版もできる（2026-12-24、Windows の 3.36.4）。preToolUse（hook pre-tool）が引数に会話の id を足し、MCP（grok desktop mcp）が抜き取る。フックは 1 回きりの印も添え、MCP は印の無い・使い済みの呼び出しを断る（B-0147。実物のアプリでは未確認: 印の付いた呼び出しが通ること、フックが動かないときに断ること） | できる。MCP の MUSE_SESSION_ID で参加し、受け入れの知らせで PreLLMCall が参加の文を渡した |
| 起こす知らせで起きる（渡せた・会話が無い・動いていて渡せない、を正しく答える） | できる。端末はプラグインの monitor（claude-code watch）、Desktop は mod（register.ts・wakes.ts）が $.prompt.submit で入れる。中断した会話に捨てられた物は held、次に動いたら failed（2.1.335 で測った）。部品は absent を返さず、会話ごとの watch が消えると常駐が呼び出しの返事で渡す。mod の watch が会話の途中で終わったら、間をおいて立て直し、続かなければ次のターンの始まりに AI に伝える（B-0162。2026-12-30、Windows の 2.1.358 を Desktop の起動のされ方で動かし、watch を止めて立ち直る事と、プラグインを読み直しても 1 本だけな事を確かめた。Desktop の画面では未確認） | できる。codex deliver が app-server の制御ソケットに turn/start で渡す。会話が無ければ absent、断られたら failed。生成中の会話には同じターンに足すので held は返さない。matomezu run の中は run が CLI プロンプトに打ち、入力を待っていない・下書きがあると held、会話が無いと absent、打っても 5 秒のうちに話しかけのフックが来ないと failed で打ち直さない（使用量が多いときのモデルの勧めの画面に Enter が吸われた。M-0615）（internal/ptyrun）。ターンが動いている・許可を求めている間は 2 秒で諦め（ほかの待ちは 20 秒）、諦めた知らせは次の呼び出しの結果に載り、ターンが終わればすぐ流し直す（2026-12-15 に 0.177.4 で確かめた。M-0705）。制御ソケットの常駐に会話が無いとき（デスクトップ版・VS Code の拡張・codex --no-daemon）は、同じ CODEX_HOME を読む app-server を立て、会話のキュー（thread/queue/add）に決まり文 WakeCallText だけを積み、拾われたら woken と答える。中身は次の呼び出しの結果で渡る。会話を持つ側がキューを見るのは約 10 秒ごとで、15 秒で拾われなければ取り下げて absent、作業中なら積まずに failed（ターンの途中で落ちた会話は、終わりが記録に書かれないので、記録が 2 分動いていなければ積む）。キューの無い古い Codex は absent のまま（分けた CODEX_HOME の app-server 0.169.0・0.180.0-alpha.5 を matomezu とつなぎ、起きて中身が届く事と、閉じた会話に文が残らない事を確かめた。2026-12-24 に Windows の本物のデスクトップ版 26.1218.5643.0 と Cursor の Codex の拡張 26.1218.51550 でも、何も打たずに起きて道具を呼んだ。VS Code その物は未確認。M-0853）。Mac のデスクトップ版でも確認した（下の M-0900） | できる。opencode deliver がサーバー（service.json）に synthetic で送る。会話・サーバーが無ければ absent、断られたら failed。生成中には割り込むので held は返さない。渡せたとき・常駐を起動し直したあとに起きるのを確かめた（M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデル）。watch が終わったら、プラグインが 1 秒から倍々（上限 60 秒）の間をおいて立て直し、続かなければ、参加している会話の利用者の発言のターンに 1 度だけ AI に伝える（M-0982。2026-12-27、WSL の opencode v2.6.7 と偽のモデルで、立て直したあとに起きることと、伝わることを確かめた。Windows の v2.6.7 では、立て直しと、終わった訳が保管庫フォルダの opencode-watch.log に残ること、`opencode service restart` で watch が替わること、空のコンソールの窓が開かないことを確かめた。デスクトップ版で `opencode service restart` が効くかは未確認）。待っている会話に送った AI 間メッセージで起き、3〜4 秒で返事が届いた（M-0940。2026-12-27、macOS 27.2.1 の opencode v2.6.7（端末版とデスクトップ版）、DeepSeek V4.1 Flash 1214 Free）。Windows の端末版・デスクトップ版と WSL のデスクトップ版の結果は下の節 | matomezu run の中でできる（M-0756 で確かめた）。matomezu run antigravity（agy）が立てる watch（antigravity watch）が antigravity deliver を呼び、matomezu run が CLIプロンプトに打つ。matomezu run の外の agy には渡さない（M-0773 で調べた。agy の中の言語サーバーの鍵はフック・MCP に来ず、AI のシェルのコマンドの環境にだけ入る。共有の CLI サーバー（agy --server）は daemon/cli-server.json の鍵で送れるが、ほかの agy が持つ会話あても受けて既読にする。会話のリフレッシュは agentapi では打てないので、包む案内は変わらず、作らないと決めた）。デスクトップ版でもできる（M-0758。WSL のハブ 2.42.0 で、ほかの部屋からの send_message が「Message from System」として会話に入り、AI が send_message で返事をしたのを確かめた）。プラグインのサイドカー（sidecars/notices、matomezu antigravity sidecar）をハブが立て、その watch が antigravity deliver を呼び、deliver がハブの agentapi send-message でシステムメッセージとして送る。止まっている会話は起き、ターンの途中なら同じターンに入るので held は返さない。agentapi は無い会話にも送れたと答えるので、先に get-conversation-metadata の NotFound で absent を返す。サイドカーにはハブがつなぐ所と鍵（ANTIGRAVITY_LS_ADDRESS・ANTIGRAVITY_CSRF_TOKEN・ANTIGRAVITY_AGENTAPI_EXE）を渡すが、フックと MCP には渡さない。CLI の agy の下で立ったときは何もしない（agy 1.6.1 は agy -p でも対話の agy でもサイドカーを立てなかった。M-0773）。agy plugin install で入れたときも、サイドカーが写され、ハブがすぐ立てた（引数・権限を宣言しないので、有効のまま始まる） | matomezu run の中でできる（M-0858 で確かめた）。matomezu run grok が立てる watch（grok watch）が grok deliver を呼び、matomezu run が CLIプロンプトに打つ。許可の問いが出ている間・ターンの間・別の会話が前に出ている間は打たない。Windows でもできる（2026-12-24。CLIプロンプトの印が > で、改行は Shift+Enter のキーで打つ。初めの Enter が効かず、送り直して入った回があった）。書きかけがある間は打たず、消すと入った。デスクトップ版は、AI が裏で動かし続ける `matomezu grok desktop watch` の出力で起きる（2026-12-24、Windows の 3.36.4 で、受け入れとメッセージの 11 回とも 20 秒以内に起きた。2 時間 43 分止まっていた会話も起きた）。アプリを閉じると watch も止まり、開き直したあとは話しかけるまで届かない。watch が切れたままなら、フックが 10 分おきと、利用者が話しかけたときに AI に伝え直す（M-0894）。M-1022 から、Windows と Mac のデスクトップ版は、アプリが立てる MCP の子のプロセスが、アプリに頼んで起こす。見張りは、使えないときと WSL だけ（下の M-1022 の節） | できる。session-message send の accepted で成功。target_gone は会話なし。起動途中の owner_unavailable は失敗 |
| 呼び出しの結果の一部だけを AI に渡したとき、渡っていない知らせをターンの終わりに渡し直す | —（結果をそのまま読む。名乗らない） | できる。Stop と、Esc で割り込んだときの Interrupt（hook stop）が rollout と照らす（M-0702。参加が外れた事の知らせも同じに確かめ、渡っていなければ次のターンの始まりか呼び出しの結果で伝える。M-0863。2026-12-23 に 0.180.0 で確かめた） | —（名乗らない。未確認） | 未確認 | 未確認 | できない |
| matomezu run の中で、コマンド・画面・Vim mode のあとも起こす知らせを打つ | — | 作った。未確認（M-0639）。会話を替えないコマンド（clients/codex/program の KeepCommands: /pwd /ps /mcp /stop /raw /plan /theme /status /hooks /warnings /tui /memories /export /model）を送っても会話を忘れず、画面の写しの空でない一番下の行に「? for shortcuts」が出ているときだけ打つ（Codex 0.177.3 の出力を写しに通して確かめた。--no-alt-screen・tui.show_tooltips=false でも出た）。ほかのコマンドと、打つ・消す・カーソルを動かすのほかのキーのあとは、話しかけのフックまで待つ。Codex が案内の文を変えると打てなくなる（待つ側。呼び出しの返事で渡る） | — | 一部（M-0756）。空の CLIプロンプトは、一番下の行の「? for shortcuts」で見る（ターンの間・許可の画面・コマンドの一覧は esc to cancel）。/clear・/new のあとは新しい会話へ打つ。会話を替えないコマンドは数えていない（送ったあとは次のフックまで打たない）。Esc で割り込んだターンにはフックが来ないので、ターンの間の Esc・Ctrl+C のあとに空の CLIプロンプトに戻ったら、ターンが終わったと見る（確かめた） | できる（2026-12-31 に WSL の Grok 2.0.31 で、偽のモデルを使って確かめた。M-1092）。会話が 2 つあるときも、/compact（/comp から候補で選ぶ・Ctrl+C で取りやめるも）・/context・/session-info・/info・/copy・/usage・/cost・/mcps・/hooks・/theme・/model・/compact-mode・/release-notes のあとに打つ。コンパクトの間と、上に重なる画面の間は打たない（画面の「Compacting…」「Esc close」「Esc back」で見分ける）。ほかのコマンドのあとは、次の発言まで待つ。Vim mode・Windows・Mac は未確認 | — |
| 起きた後に正しく動く（知らせを読んで作業を続ける） | 未確認。モデルの動き。モデルごとに確かめる | 未確認。同上 | できる（M-0940。2026-12-27、opencode v2.6.7。macOS・Windows の端末版とデスクトップ版と、WSL のデスクトップ版で、知らせで起きたモデルが `send_message` で正しく返信した。モデルは DeepSeek V4.1 Flash 1214 Free（macOS だけ）と Muse Glimmer 1.5 30B） | できる（M-0756 で確かめた）。打たれた知らせの文でターンが始まり、AI が答えた | できる（M-0858 で確かめた）。ほかの AI の問いに send_message で答えた。Grok の自動の判定が、AI あての返信を止めて許可を求めることがある。デスクトップ版も、ほかの AI の問いに send_message で答えた。自動の判定（Auto-Review）が止めることがあるので、許可リストに足す（下の「推奨設定」） | WSL では起きて返信する。導入時の送信許可は下記 M-1021（Windows と macOS は M-1129）、個別に許可する手順は M-1011。Windows は下記 M-1013。macOS は下記 M-1012 |
| ツールの使い終わりを伝える | できる。PostToolUse（hook context-use） | できる。PostToolUse（hook context-use） | できる（B-0160。2026-12-30、WSL の opencode v2.6.7、偽のモデル）。execute.after のフック（hook tool-used）。execute の中のツール・失敗したツール・中断されたツールでも来る。続けて使った物は 1 つにまとめる。サブエージェントは一番上の会話で伝える | 作った。未確認（M-0756）。PostToolUse（hook context-use）。コンテキストの量は、会話の記録にモデルの上限が無いので読めないと送る | できる。PostToolUse・PostToolUseFailure（hook context-use） | できない |
| 直近のコンテキストの量と棒の上限を伝える（上限が読めなければ 25 万を目安にする） | できる。自動圧縮が有効なら autoCompactWindow、無ければモデルの上限 | できる。config.toml の総量に対する model_auto_compact_token_limit、無ければ記録の model_context_window | できる。2026-12-27 に v2.6.7 と偽のモデルで（M-0969）、応答ごとの量とモデルの上限がフックに届くことを確認 | 作った。CLI 1.6.2 の記録の形と模擬入力で確認。AGY_CLI_AUTO_COMPACT_OVERRIDE の量の指定を使う。割合指定はモデル容量が分からないため換算できない | できる（M-0902。2026-12-25 に Windows の端末版 1.0.116 とデスクトップ版 3.36.4 で、Grok の表示とほぼ同じ量が出ること、デスクトップ版は会話を縮めたあとも次の返事で追いつくことを確かめた）。フックに量が来ないので、会話の記録（公式に約束された形ではない）を読む。端末版は updates.jsonl と signals.json（2026-12-24 の記録で形を確かめた）。最初のターンがツールを使わずに終わると、量は出ない。デスクトップ版は session.sqlite（3.36.4 の記録の写しで読めた。Windows で 3〜5 ミリ秒）。会話のコンパクトのあとは、次のモデルの応答まで前の量が残る。どちらも上限はモデルの上限で、自動圧縮の割合の設定は使わない | できない |
| 今のモデルを伝える | できる（2026-12-22 に 2.1.355 で確かめた。M-0786）。SessionStart と PostModelSwitch（hook model）のほかに、PostToolUse（hook context-use）と Stop（hook stop）の入力の model でも伝える。会話のクリアのあとと -p の SessionStart には model が無い。サブエージェントの中のフックは伝えない | できる。SessionStart（hook model）と、MCP の呼び出しの _meta | できる。モデルの呼び出しの前の context のフックで、ターンの頭と、前に伝えた物と違うとき（hook model）。届かなければ次の呼び出しで送り直す（B-0146）。サブエージェントの会話は伝えない（M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデルでモデルを替えて確かめた） | できる。会話の始まりとターンの頭と、モデルが変わったときの PreInvocation。サブエージェントの会話は伝えない | できる。SessionStart の modelId。effort はステータス行のコマンドにだけ来るので伝えない | 未確認。join で AI が伝えた名前だけ |
| 許可を求めたを伝える | できる。PermissionRequest（hook context-use） | できる。PermissionRequest（hook context-use）。Codex の自動の判定（turn_context の approvals_reviewer が auto_review）が答えるときも来るので、伝えない（利用者の画面に問いが出ない。Codex 0.177.4 で見た）。許可をまとめて求めるツール（request_permissions）には PermissionRequest が来ないので、PreToolUse（hook pane）で伝える。自動の判定と、利用者に聞かない設定（approval_policy が never か、granular の request_permissions が false）では伝えない（M-1100。デスクトップ版の画面では未確認） | できない。フックが無い | デスクトップ版は作った（M-0834。2026-12-23 に WSL のハブ 2.43.0 で WAITING と requestedInteraction.permission の検出・承認後の遷移を実測。サイドカー通しの実機確認は未確認）。許可の画面にフックが来ないため（M-0756）、サイドカーが watch SSE（sessions=1）で参加中の親会話を受け、2 秒ごとに GetConversation（IDLE は弾く）と stepOffset 付き GetCascadeTrajectorySteps で WAITING を読んで POST /api/ai/context-use（permission-asked）を送る。常駐が受けなかった知らせは、次の見回りで送り直し、失敗をログに残す（B-0161。偽のハブのテストでだけ確かめた）。非公開の口をどの会話でも読めなければ、印を出さずログに残し、開発ビルドだけ AI へ 1 度知らせる。1 つの会話だけ読めなければ、その会話の印だけを下ろしてログに残し、ほかの会話は見張り続ける（B-0118）。CLI とサブエージェントの子会話は未対応 | できる（M-0858）。Notification のうち許可の物。何の許可かは来ない。デスクトップ版は伝えない（許可を求めたフックが無い） | できない |
| 許可の問いに答えたを伝える（鳥の許可待ちの印を下ろす） | 作った。未確認（M-0701）。許したときのフックが無いので、mod が tool.check で問いになった呼び出しを覚え、tool.run（許されて動き出す前）で hook context-use に PermissionAnswered を渡す（Web の取得・検索は tool.run を聞かないので、終わるまで印が残る）。断ったときは Interrupt（reason permission_denied。hook context-use）。mod の無い古い版は、ツールが終わる（PostToolUse）まで残る | 作った。未確認（M-0701。matomezu run の中だけ）。run が、許可を求めている間に問いに答えるキー（文字・Enter・Esc・Ctrl+C）を読んだら伝える（許した・断ったは見分けない）。matomezu run の外は、許したらツールが終わる（PostToolUse）まで、断ったら Interrupt（ターンの終わり）まで残る | できない。フックが無い | デスクトップ版は作った（M-0834。サイドカー通しの実機確認は未確認）。サイドカーが WAITING の解除（または IDLE・読めない状態）を見て POST /api/ai/context-use（permission-answered）を送る。PostToolUse も同じ toolCall.id を送る。CLI は未対応 | 作った。未確認（M-0858）。許したあとの PostToolUse。デスクトップ版は使わない（許可を求めた事を伝えないため） | できない |
| 許可の問いに画面から答える（許す・断る） | できる（2026-12-23 に 2.1.357 で確かめた。M-0032）。PermissionRequest のフックが画面の答えを待ち、その間も端末に問いが出ている。画面で許すと実行し、断ると理由が AI に届く。端末で許すと PostToolUse の知らせで、端末で断るとフックが SIGTERM で止められて、画面の問いも消える | できる（2026-12-23 に 0.180.0 で確かめた。M-0032）。matomezu run の中で、端末のフォーカスが外れている間だけ待つ（待つ間は端末に問いが出ない）。フォーカスが戻ると端末の問いに替わる。フォーカスの出入りは打ち込んで試した。利用者の端末（Windows Terminal・Orca など）が出入りを送るかは未確認 | できない。フックが無い | できない。許可の画面にフックが来ない | できない。許可に答えるフックが無い（Grok 2.0.25 の手引き）。デスクトップ版もできない | できない |
| 自動の判定に断られて止まった事を伝える（鳥の「!」としおり） | できる（2026-12-23 に 2.1.357 で確かめた。M-0838）。PermissionDenied（hook denied）が断られた操作とわけを、Stop（hook stop）が会話の記録から読んだ最後のツールの呼び出しの id を伝え、常駐が突き合わせる。利用者が話しかけると消えた。端末に「Run anyway?」の問いが出ている間に Stop が来るかは未確認 | 未確認。部品に断りの知らせは無い | 未確認。同左 | 未確認。同左 | できない（M-0858）。手引きには PermissionDenied のフックがあるが、部品はまだ読まない | できない |
| ターンの始まりを伝える | できる。UserPromptSubmit（hook prompt）。知らせで始まったターンは入力の文で見分ける | できる。UserPromptSubmit（hook prompt） | できる。session.hook("prompt")（hook prompt。知らせのターンは印 WakeMetadata で見分ける） | できる（M-0756 で確かめた）。PreInvocation の invocationNum が 0 の呼び出し（hook prompt）。入力は lastUserInput。サブエージェントの会話のターンは伝えない | できる。UserPromptSubmit（hook prompt）。サブエージェントの会話のターンは伝えない。デスクトップ版は、利用者が話しかけたターンだけ（beforeSubmitPrompt）。起こす知らせで始まったターンでは、このフックが来ない | できる。手入力は UserPromptSubmit、会話間の知らせは PreLLMCall の最初の呼び出し |
| ターンの終わりを伝える | できる。Stop（hook stop） | できる。Stop と、Esc で割り込んだときの Interrupt を Stop として伝える。Interrupt のフックは Codex が 1 秒で打ち切るので、ターンの終わりを先に伝える（M-1100。2026-12-31、Windows の Codex 0.180.0、偽のモデルで、3 回とも打ち切られずに終わった） | できる（B-0160。2026-12-30、WSL の opencode v2.6.7、偽のモデル）。session.execution.succeeded・failed・interrupted（hook turn-ended）。最初の応答の前の中断とモデルが無い失敗でも、起こす知らせのターンでも 1 度ずつ来た。サブエージェントの会話は伝えない。クリアの準備は、応答した会話の succeeded だけを watch に伝える | できる（M-0756 で確かめた）。Stop（hook stop。terminationReason は NO_TOOL_CALL、fullyIdle は true だった）。サブエージェントの会話の Stop はターンの終わりにしない（未確認） | できる。Stop・StopFailure・StopCancelled（hook stop）と、終わりのフックが来ないターンのための Notification の idle_prompt。サブエージェントの会話は伝えない。デスクトップ版は stop（status が completed・error で来るのを見た） | できる。Stop |
| 中断したターンでは続けさせない | 未確認。部品は見分けない。Claude Code が中断で Stop を起こさない事に頼る | できる。Interrupt では続けさせず、会話も空にしない（ClearableTurnEnd） | —（続けさせる仕組みが無い） | できる（M-0756 で確かめた）。Esc で割り込むと Stop が来ないので、続けさせる事が無い | できる（M-0858。Ctrl+C で StopCancelled が来る）。StopCancelled では続けさせない。デスクトップ版は、stop の status が completed のときだけ続けさせる。利用者が止めたターンの値は未確認 | 未確認 |
| ターンの終わりに続けさせる（1 ターンに 1 度） | できる。Stop の答えで block（stop_hook_active で 2 度目を出さない） | できる。Stop の答えで block（stop_hook_active） | できない | 作った。未確認（M-0756）。Stop の答え {"decision":"continue","reason"}。フックが続けさせた続き（continuationActive）は続けさせない | できる（M-0858 で確かめた）。Stop（reason が end_turn の物だけ。会話を閉じるときの Stop は答えが捨てられる）の答えで続けさせる。続けさせた文は画面にも出る（Stop hook feedback）。続き（stopHookActive）は続けさせない。デスクトップ版は stop の followup_message で続けさせ、loop_count が 1 以上の続きでは続けさせない。文は利用者の発言の形で画面に出る（試し用のフックで確かめた。matomezu の部品では未確認） | 未確認。Stop で続ける理由を返す処理はある |
| リフレッシュリクエストで会話のクリアをして文を打つ | できる。mod が turn.complete で /clear を打ち、文を submit（hook prompt --refresh=clear,compact。古い常駐のため --refreshable も）。中断したターンの終わりには訊かない。matomezu run には対応しない | できる（matomezu run の中だけ）。run が /clear を打ち、断りの文が出なければ文を打つ（Windows の Codex 0.169.0 でも確かめた。M-0831） | できる（M-0836・M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデル）。MCP で頼みを出し、表示中の端末に新会話が開く。最初の入力に引き継ぎの文と参加の案内があり、前の会話は not-joined。会話のフォルダとホームで使う matomezu が違っても移る（M-0975。同じ日に同じ形で確かめた）。デスクトップ版は、同梱の画面のプラグイン（gui/）をアプリの許可の問いで許すとできる（M-0977。同じ日に、WSL で Linux 版のアプリ v2.6.7、偽のモデル。2026-12-28 に macOS と Windows のアプリ v2.6.7、無料の DeepSeek V4.1 Flash でも確かめた。M-0985）。新しい会話がタブに開き、参加が移ると前のタブが閉じる。裏のタブの会話は裏のまま移る。画面の無い会話（TUI を閉じた・アプリの許可がまだ）の頼みは、待たずに断る。裏のタブの会話は、macOS と Windows では未確認。端末版の実モデルでは、macOS と Windows で確かめた（M-0940。2026-12-27、opencode v2.6.7。macOS 27.2.1 は DeepSeek V4.1 Flash 1214 Free と Muse Glimmer 1.5 30B、Windows は Muse Glimmer 1.5 30B） | 作った（M-0842）。デスクトップ版は、サイドカーが watch（?refresh=clear。ハブ 2.24 以上は clear,compact）で名乗り、Stop フック（refresh-ready）のあと event: refresh を受けて ConversationService/CreateConversation（projectId・environmentId・.matomezu-model・作業名タイトル・prompt 直接渡し）で新しい会話を作り、1 ターン目の PreInvocation（CarrySession / rebindRefreshed）で参加を移す。失敗時は旧会話を残して refresh-ack で 1 度知らせる。CLI は matomezu run の中で /clear を打つ（実機 PTY で /clear 後の新会話フック発火を確認。サイドカー・run 通しの実機確認は未確認） | できる（M-0858 で確かめた。matomezu run の中だけ）。run が /new を打ち、参加を新しい会話へ移す。前の会話は Grok の中に残る。Windows でもできる（2026-12-24。コンパクトは打たれて終わるところまで見た）。デスクトップ版は Windows（M-0956。2026-12-27、アプリ 3.36.4）と Mac（M-1039。2027-01-01、アプリ 3.37.9。結果は下の M-1022 の節）でできる。見張り（matomezu grok desktop watch）が非公開の口で、同じ会話の履歴を空にして文を送る。会話の id は変わらないので、見張りが clearIn=same を名乗り、常駐は同じ会話に送った文が来たら済んだと見て、参加の文を渡し直す。空になる前にほかの文が会話に来たら、消さないようにやめ、次のターンの終わりにもう一度する（自動テストだけ）。別に立てた常駐で、頼む→ターンの終わり→空になる→文が打たれる→そのあとの知らせでアプリの中の見張りが起こす、までを確かめた（常駐に伝えるフックは手で呼んだ。アプリが本物のフックに渡す文が、送った文と同じなのは確かめた）。matomezu の部品のフックだけの通しもできた（M-0974。2026-12-27、Windows、アプリ 3.36.4）。頼む→ターンの終わり→空になる→文が打たれる→参加の文が AI に渡る、まで。Claude Code 用の matomezu のプラグインが .cursor-plugin/plugin.json の無い古い版だと、AI がそちらの MCP サーバーを選び、not-joined と返ることがある。Windows のアプリはフックの入力の `'` を `''` に増やすので、フックが元に戻す（戻さないと、送った文と合わず、参加の文が渡らない。ツールを使う前のフックが書き戻す、matomezu のツールの引数も同じ）。Windows のアプリの版が上がったら、`'` がまだ増えるかを見て、増えなければ戻す処理（clients/grok/desktop の undoubleQuotes）を消す。Auto-Review を選んでいるときは、文にその印と利用者の設定を添えるので、クリアのあとのシェルが確認待ちで止まらない（M-1023。2026-12-29、Windows、アプリ 3.36.4、Auto-Review (Sandboxed)。文を送る所を直に呼んで 1 回。文のターンの pwd と、裏のコマンドが終わって起きたターンの whoami が、どちらも確認なしで動いた）。チームに入っている人と、ホームの .cursor に permissions.json がある人には添えないので、確認待ちになりうる。チームのアカウントでは試していない。M-1022 から、起こす役の子のプロセスが、Windows ではクリアとコンパクト、Mac ではコンパクトと、アプリ 3.37.9 からクリアを受ける。デスクトップ版で頼みの答えが届かないときは、文の id で並びと出来事から探して見届ける（B-0147。2027-01-01、Windows の 3.37.9 で、止まった会話への頼みの答えを捨てて、空になったと見届けることと、並びの答えの形を確かめた。未確認: ターンが動いている間・取り下げ・Mac） | できない |
| リフレッシュリクエストで会話のコンパクトをする | 作った。未確認（M-0614）。mod が turn.complete で $.session.compact。DISABLE_COMPACT なら compact を名乗らない | 作った（M-0614。matomezu run の中だけ）。run が /compact を打ち、PostCompact まで（上限 5 分）ほかの文を打たない。2026-12-30 に WSL の Codex 0.180.0 で、利用者が打った /compact（続けて 2 回も）と、matomezu run に頼んだコンパクトのどちらのあとも、渡した文が 1 秒以内に打たれる事、要約の途中で渡した文は要約が済むと打たれる事を確かめた（M-1053。/compact では UserPromptSubmit が来ないので、手が空いたままと見る）。参加した会話でも、WSL・Windows・macOS の Codex 0.180.0 で、リフレッシュリクエストのコンパクトと、利用者が打った /compact のどちらのあとも、ほかの AI の知らせが 1 秒以内に打たれ、AI が答えた | できない | CLI は作った（M-0842。matomezu run の中だけ）。run が /compact を打ち、完了時の Stop（TERMINAL_CUSTOM_HOOK と transcript の新規 CHECKPOINT）で、要約が済んだ事と手が空いた事を matomezu run と常駐に知らせる（手が空いた事は B-0118 から。agy 1.6.2 で /compact 実行・CHECKPOINT 記録・Stop 発火を実測。2026-12-30 に agy 1.6.5 の matomezu run で、/compact のあとに渡した文が打たれ、AI が答える事を確かめた）。デスクトップ版は作った（M-0932）。ハブ 2.24 以上のサイドカーが watch（?refresh=clear,compact）で名乗り、画面と同じスラッシュコマンドの項目を LanguageServerService/SendUserCascadeMessage に送って、CHECKPOINT が付くまで待つ（文字の /compact はただの文として届く）。待つ間は起こす知らせを止める。付かずに止まれば refresh-ack で失敗を知らせる。ハブ 2.43.0 で、要約される事・動いている間に送るとターンのあとで要約される事・PreInvocation（lastUserInput が /compact）と Stop（TERMINAL_CUSTOM_HOOK）が来る事・入力欄の書きかけの文が残る事を実測。常駐からの通し（頼む→ターンの終わり→要約→参加の文の渡し直し、失敗の知らせ）は、別の常駐と本物のサイドカー・フックに偽のハブをつないで確かめた。本物のハブでの通しと、自動コンパクトとの重なりは未確認 | できる（M-0858 で確かめた。matomezu run の中だけ）。run が /compact を打つ。2026-12-30 に WSL の Grok 2.0.31 で、利用者が打った /compact（続けて 2 回も）と、matomezu run に頼んだコンパクトのどちらのあとも、渡した文が 1 秒以内に打たれる事、要約の途中で渡した文は要約が済むと打たれる事を確かめた（M-1053）。参加した会話でも、WSL と macOS の 2.0.31 と Windows の 1.0.122 で、リフレッシュリクエストのコンパクトと、利用者が打った /compact のどちらのあとも、ほかの AI の知らせで起きて答えた（Windows の利用者の /compact は、手元のモデル gemma-4-12b で）。デスクトップ版は作った（M-0937。Windows と Mac の 3.36.4 以上だけ名乗る）。watch が、アプリの裏の daemon の口（Windows は名前付きパイプ grok-build-desktop-<利用者>-<hash>）へ AgentHostService/SendAction で summarizeAction を送り、会話の出来事（AttachSession）で要約の終わりを見届ける。公式に約束された口ではないので、版・つなぎ・会話の答えの形を、常駐につなぐたびに確かめてから名乗り、呼び出しが無いと答えられたら名乗りを下ろす。要約できずに切り詰められたら、そう知らせる。会話が動いている間に送ると、ターンのあとで要約され、書きかけの文は残る（M-0933）。2026-12-26 に Windows と Mac の 3.36.4 で、別の常駐と、アプリのシェルから動かした本物の watch で確かめた事: 返事の途中で頼むと、そのターンのあとで要約される・要約のあとも起こす知らせで会話が起きて、シェルのコマンドを動かせる。フックは手で呼んだ（アプリのフックからの通しは未確認）。切り詰めの知らせは偽の daemon でだけ確かめた。頼みには、アプリの送り方と同じ印（hostFiresTurnHooks）を添える。無いと、コンパクトのあと、知らせで始まるターンで stop のフックが来ない（M-0955。2026-12-26 に Windows の 3.36.4 の、画面で開いた試しの会話で、印の有り無しを比べて確かめた）。matomezu が WSL（Linux）で動くときは名乗らない（頼むと断られる）。自動のコンパクトとの重なりは未確認 | できない |
| 会話のコンパクトのあと、参加を伝える文を渡し直す（頼んだ物も自動の物も） | 作った。未確認（M-0614）。SessionStart（source compact）のフック hook model が /api/ai/compacted を呼び、additionalContext で渡す。要約のすぐあとに来る | 作った。未確認（M-0614）。SessionStart（source compact）は要約のあと最初に打った文で来る。PostCompact の hook context-use が済んだと知らせる | できる（M-0652・M-0969。2026-12-27、WSL の opencode v2.6.7 で、偽のモデルに届いた要求を見て、頼んだ物・自動の物・裏で先に作った要約に入れ替わる物（v2.3.1 からの既定）を確かめた）。compaction のフックで印を付け、要約のあとの最初のモデルの呼び出し（会話の頭が新しい要約）で hook compacted が /api/ai/compacted を呼び、参加を伝える文を文脈の項目に入れ、その呼び出しにも、最後の入力の前（要約が最後ならそのあと）に足す（足す所は M-0998。2026-12-27、WSL の opencode v2.6.7、偽のモデル）。/compact のあと、参加の決まりを答え、送信も通った（M-0940。2026-12-27、macOS 27.2.1 の opencode v2.6.7（端末版とデスクトップ版）、DeepSeek V4.1 Flash 1214 Free） | 作った（M-0842。デスクトップ版・CLI の両方）。PreInvocation が transcript の新規 CHECKPOINT（step_index）を検知して /api/ai/compacted を呼び、injectSteps で渡し直す（自動コンパクト・CLI の /compact とも。通しは未確認） | できる（M-0858）。PostCompact で受け、次のツールのあとかターンの終わりに渡す。デスクトップ版は、コンパクトの前のフック（preCompact）で受け、次の話しかけ・ツールのあと・ターンの終わりのどれか早い所で渡す（M-0933・M-0937。2026-12-25 に Windows の 3.36.4 で、頼んだコンパクトの次の話しかけで渡るのを確かめた。2026-12-26 に同じ版の、参加していない試しの会話で、書き留めた代わりの文が、頼んだコンパクトのすぐあとのターンの終わりに渡り、続きのターンが 1 回だけ始まるのを確かめた（M-0955）。参加中の会話と本物の watch での通しは未確認。自動のコンパクトでは未確認） | できない |
| 参加を伝える文を、そのあとのターンも会話に持ち続ける（ターンごとの文と別に） | できる。additionalContext は会話の記録に残る | できる。additionalContext は会話の記録に残る | できる（M-0652・M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデルで確かめた）。参加を伝える文は、ターンごとの項目（足す文が無いターンに消すと、opencode が「無視せよ」と会話に足す）と別の項目に入れ（hook prompt --joined=split）、参加者が結ばれていない会話では消す | 未確認（M-0756）。injectSteps の systemMessage は会話の記録に残り、モデルに届く（実機で確かめた）。ターンごとの文と分けて持ち続けてはいない | できない（M-0858）。参加の文は会話の記録に残るだけで、ターンごとの文と分けて持ち続けてはいない | 未確認 |
| 利用者が始めた新しい会話へ参加を継ぐ | できる。/clear は同じプロセスの新しいセッション id として、フックの host で移す（rebindByHost）。Desktop の /clear は同じチャットスレッドで移す（rebindByThread） | 未確認（M-0087 では見ていない） | 端末版はできる。デスクトップ版はできない（/clear は無く、/new は前のタブを残して新しいタブを開く。離れた会話を伝えるのは TUI のプラグインだけなので、参加は前の会話に残り、新しい会話は not-joined。M-0940。2026-12-27、macOS 27.2.1 の opencode v2.6.7、DeepSeek V4.1 Flash 1214 Free。端末版の /new は同じ日に macOS でも移った）。端末版の確かめ（M-0087・M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデルで、A で参加→/new→B で送れて起こす知らせも B に届き、A からは参加者でないと断られるのを確かめた。Windows の matomezu.cmd だけのときは未確認）。/new・/clear は前の会話を残して次の発言で新しい会話を作る（v2.3.0）。TUI のプラグインが離れた会話と開いた会話を RPC で渡し、最初のターンの hook prompt --replaces で移す（rebindReplaced）。MCP は呼び出しを運んだ会話を X-Matomezu-Call-Session で添え、移したあとは新しい会話だけが参加者として通る。TUI を開き直したときは継がない。前の会話の参加者は、TUI に出ていない間は生きていない（下の「利用者が AI と話している所に出ていない会話の参加者を生きていないとする」の行。M-0645） | できる（M-0759。WSL の agy 1.6.1 で、join→受け入れ→/clear のあとの新しい会話で read_folder my-workdesk が参加者として通り、参加を伝える文も届き、ほかの部屋からの send_message も新しい会話に打たれて返事をしたのを確かめた）。CLI の本体（agy）は会話を 1 つずつ持つので、MCP が本体をセッションと同じだけ生きるプロセスとして名乗り（--session-ends-with program）、/clear・/new のあとのフックの host で移す（rebindByHost）。agy を終えると参加者は受け入れたまま、生きていない（lapsed）になる。デスクトップ版はハブがいくつもの会話を持つので名乗らず、移さない。デスクトップ版には、新しい会話が前の会話を継いだと見分ける手がかりが無い（M-0774。WSL のハブの language_server 2.42.0 で、利用者が画面から開いた会話の、ハブの会話の一覧（~/.gemini/antigravity/conversation_summaries.db）の parent_conversation_id と、agentapi get-conversation-metadata の parentConversationId が空なのを確かめた。parentConversationId はサブエージェントの親を指す。フックの入力は conversationId と rootConversationId だけで、フックと MCP の環境には agentapi を呼ぶハブの口とトークンが来ない）。本体には会話を分岐する RPC（ForkConversation）と分岐元の id（fork_parent_conversation_id）があるが、画面に分岐の操作があるかは未確認。分岐しても元の会話はハブで開いたまま使えるので、移すと動いている参加者を外すことになる | できない（M-0858）。/new のあとも前の会話が Grok の中で生き続けるので、参加は前の会話に残す。前の会話に戻って話すと知らせが届く。matomezu から頼んだクリアのときだけ移す。デスクトップ版は、作業フォルダを移すとアプリが会話を新しい id で作り直すので、移すツールの前のフックで行き先を書き留め、新しい会話の最初のツールのフックで参加者を移す。書き留めが無ければ、次に話しかけたときに、~/.grok/agent-host-daemon/projects の下の記録にある join の link で移す（M-0894。フックの transcript_path はいつも空で使えない。2026-12-25 に 3.36.4 で、移した直後のターンで参加が続き、watch も動き直すのを確かめた。記録の link で移す方は、実物では未確認） | できる。/new・/clear 後の最初の入力前に、MCP が会話の id と同じ端末のプロセス id を常駐に知らせて移す。旧会話を別端末で開いても not-joined |
| 1 つのプロセスが持つほかの会話（参加していない会話）を、参加者として通さない | —（会話を 1 つずつ持つ） | できる（M-0775） | できる（M-0783・M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデル）。参加していない会話の操作は断られ、join すると別の参加者になる。サブエージェントは、MCP が opencode のサーバーに一番上の会話を聞いて、参加者として通る。service.json のサーバーが無いとき（--standalone だけで動かすなど）は聞けず、サブエージェントは断られる | 作った。実物では未確認（M-0783。デスクトップ版も CLI も。自動テストだけ。常駐の側は opencode と同じ道。サブエージェントは _meta の一番上の会話の id で通る） | 作った（M-0858）。呼び出しごとの会話の id で見分ける。サブエージェントの呼び出しは、会話の id が親と違うのを本物で確かめた | /side では MCP を共有する。フックの会話 id が MUSE_SESSION_ID と違うので参加を移さず、知らせは元の会話にだけ届いた。/side のモデルからのツール呼び出しは未確認。/fork は元の会話だけが動き続けた |
| 参加が外れたあとに MCP が立て直されても、外れたことを会話に 1 度だけ伝える | できる（M-0846。サブエージェントが先に呼んだときに両方へ 1 度ずつ伝えるのを、2026-12-23 に 2.1.357 で確かめた。M-0856。MCP の立て直しは自動テストだけ）。MCP が立てたときのセッション id と、ターンの始まりのフック（hook prompt）で伝える。/clear で移ったあとに外れたら、移った先の会話だけに伝える（/clear の前に MCP が立て直されていれば、次のターンの始まりに伝わる） | できる（M-0846。サブエージェントが先に呼んだときに両方へ 1 度ずつ伝えるのを、2026-12-23 に 0.180.0 で確かめた。M-0856。MCP の立て直しは自動テストだけ）。ただし、親が自分のスクリプトでツールの結果の一部だけを取り出すと、親は見ないまま終わる（渡し直さない。2 回の試しのうち 1 回）。会話が移ったあとに外れたら、移った先の会話だけに伝える | できる（M-0846・M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデル。/new のあとに外れる物だけは 2026-12-23 に v2.3.0 で確かめた）。MCP のプロセスが落ちると、v2.6.7 は次の呼び出しでつなぎ直す（v2.3.0 は道具が無くなったままだった）。呼び出しを運んだ会話で引くので、参加していないほかの会話には伝えない。/new で移ったあとに外れたら、移った先の会話だけに伝える。サブエージェントが先に呼んだら、サブエージェントと親の会話の両方に 1 度ずつ伝える | 作った。実物では未確認（M-0846。デスクトップ版も CLI も。自動テストだけ）。サブエージェントは、_meta の conversation_id が root_conversation_id と違うことで見分ける。サブエージェントの呼び出しに両方が来るかは未確認で、conversation_id が来なければ親の会話の呼び出しと見て、先にサブエージェントが呼ぶと親には伝わらない | 作った。未確認（M-0858） | 未確認。退室直後の呼び出しは not-joined と退室の文を返した |
| サブエージェントが先に matomezu を呼んでも、親宛ての知らせを親にだけ渡す | できる（M-0856。2026-12-23、2.1.357）。MCP の _meta にはサブエージェントの印が無いので、PreToolUse（hook permission）が、サブエージェントのときだけツールの呼び出しの id を先に常駐に知らせ、MCP が添えた _meta の claudecode/toolUseId（フックの tool_use_id と同じ値）と照らす。フックの知らせが常駐に無い呼び出し（知らせたあとに常駐を起動し直したなど）は親の呼び出しと見て、親宛ての知らせがサブエージェントに渡る | できる（M-0856。2026-12-23、0.180.0）。_meta の threadId が sessionId と違うことで見分ける | 作った。実物では未確認（M-0856。自動テストだけ）。会話の親を opencode のサーバーに聞いて見分ける | 作った。実物では未確認（M-0856。自動テストだけ）。_meta の conversation_id が root_conversation_id と違うことで見分ける。conversation_id が来なければ親の呼び出しと見る | 未確認（M-0858）。サブエージェントの呼び出しは、会話の id が親と違うので親の物として数えない。サブエージェントの join は PreToolUse で断る（2026-12-24 に WSL の Grok 2.0.25 で確かめた）。デスクトップ版は端末版と違い、親の会話が分かれば親の参加者の呼び出しとして扱う（フックの generation_id で見分ける）。join は断る。matomezu の部品では未確認 | 未確認 |
| 閉じた会話を開き直しても（resume）、参加が続く | できる。MCP が立てたときのセッション id を添え、常駐がそれに結ばれた参加者を引く（M-0160） | できる（M-0775。2026-12-22、WSL の Codex 0.179.0 で確かめた: matomezu run の中と外で、閉じて 100 秒おいて resume すると、join し直さずにアクションが通った。外では、参加していない別の会話のアクションは not-joined で断られ、join すると別の参加者になった）。MCP が呼び出しの会話の id を添え、常駐がそれに結ばれた参加者を引く。閉じて 1 分以内なら前の MCP のまま続く | できる（M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデルで、opencode のサーバーを起動し直して確かめた）。MCP が呼び出しの会話の id を添え、常駐がそれに結ばれた参加者を引く。閉じて 80〜90 秒後に開き直しても、送信が通った（opencode のサーバーは動いたまま。M-0940。2026-12-27、macOS 27.2.1 の opencode v2.6.7（端末版とデスクトップ版）、DeepSeek V4.1 Flash 1214 Free） | 作った。未確認。同左 | できる（M-0858 で確かめた。matomezu run grok --resume <id>）。開き直すと、話しかけなくても、閉じている間の知らせが入る（2026-12-24、Windows） | できる。同じ id で開き直すと作業机が読めた |
| 閉じた会話を開き直しただけで（resume。まだ何も打たない）、閉じている間の起こす知らせが届く | 未確認 | できる（M-0782。2026-12-22、WSL の Codex 0.179.0 で確かめた: matomezu run の中は、閉じて 5・40・100 秒おいて resume したとき・resume --last・resume <id> "文"。外は、閉じて 100 秒おいたときと、app-server ごと入れ替わったとき。Windows の Codex 0.179.0 は、外で、閉じて 8 分余り（通り道が切れたあと）おいたとき）。フックは最初のターンまで来ないので、開いている会話を部品が調べて常駐に伝える（/api/ai/opened）: 外は app-server の thread/loaded/list、matomezu run の中は Codex のプロセスが開いている会話の記録（rollout）のファイル名。MCP は、ツールの一覧を覚えさせない（codex/tool-catalog-cache）と名乗る。覚えさせると、開き直しても MCP が起動しない。macOS は未確認 | できる（M-0969。2026-12-27、WSL の opencode v2.6.7、偽のモデル）。TUI を閉じて生きていないとされた間に送った知らせが、同じ会話を TUI で開き直しただけで届いた（opencode のサーバーは動いたまま） | 未確認 | できる（M-0858 で確かめた。matomezu run の中だけ） | できる。見張りが開いた会話を伝え、最初の手入力やツール使用の前に届いた |
| 常駐の起動が AI のプログラムの待つ上限より遅くても、会話がつながる | できる（M-0930。2026-12-25、WSL の 2.1.358 の claude -p で、40 秒の遅れ）。MCP は常駐を待たずに答え、ツールの呼び出しが待つ | できる（M-0930。2026-12-25、WSL の 0.180.0 の codex exec で、45 秒の遅れ） | 未確認（同じ作り） | 未確認（同じ作り） | 未確認（同じ作り） | 未確認 |
| 読むだけの MCP 公開ツールを、利用者に許可を聞かずに使う | 作った（プラグインのフックが、読むだけの物を許す） | できる（M-0782。2026-12-22、WSL の Codex 0.179.0 の codex exec を、利用者に聞く設定にして確かめた: list_books・read_book は聞かれず、perform は聞かれる。`matomezu plugin install codex` の問いに y と答えると、書き込む物も聞かれない設定になる（M-0826。下の「設定で避けられる許可」））。tools/list の印 readOnlyHint を見る。印の無い物は聞く | 未確認 | 未確認 | 既定の自動の判定では聞かれなかった（M-0858）。許可の設定は書かない | 未確認 |
| 利用者が AI と話している所に出ていない会話の参加者を生きていないとする | —（使わない） | —（使わない） | できる（M-0645・M-0969）。2026-12-13 に WSL の opencode v2.3.0 で、部品の側だけ確かめた: TUI で会話を出して閉じると 32 秒後に hook offscreen がその会話を送り、開き直すと 2 秒で空を送る。実行の始まりと終わりは、TUI に session.execution.started・succeeded・failed・interrupted で来る（PATH に呼び出しを記録するだけの matomezu を置いた別のサーバー）。同じ日に、別の保管庫フォルダの常駐と別のサーバーで、本物の流れも確かめた: TUI を開いている間は同じ名前の join が workroom-in-use で断られ、閉じて 31 秒で生きていない（lapsed）になって join が通り、開き直すと 6 秒で生きているに戻る。v2.6.7 でも、閉じると lapsed、開き直すと生きているに戻り、待たせた知らせが届いた（M-0969。2026-12-27、偽のモデル）。TUI のプラグインが、出している会話と実行中の会話を 5 秒ごとにサーバーのプラグインへ渡す。一度 TUI に出て、TUI にもターン（始まり・モデルの呼び出し）にも 30 秒見なかった会話の集まりを、hook offscreen で常駐に送り直す。常駐はその参加者に起こす知らせを貸さず lost（鳥は zzz）にし、名前で join すると画面で引き継ぐかを選べる。また出たら待たせた知らせを渡す。一度も TUI に出ていない会話（opencode run・web）は今のまま。デスクトップ版では、アプリを閉じて約 90 秒たっても生きているのまま（TUI に出ない会話なので）。端末版は macOS でも、閉じると lapsed、開き直すと生きているに戻った（M-0940。2026-12-27、macOS 27.2.1 の opencode v2.6.7） | —（使わない） | —（使わない） | 未確認。端末のプロセスを会話と同じだけ生きるものとして伝える |
| 部品の行の食い違いを伝える | できる。本体が読めない行を、ターンの始まり・会話の始まりのフックで AI に渡す（partCall） | できる。同上 | できる。同上（talked --format split の forAi に） | 作った。未確認（M-0756）。会話の始まり（SessionStart）とターンの頭の PreInvocation で injectSteps に足す。部品の版は、フックに渡る PLUGIN_ROOT の plugin.json から読む | 作った。未確認（M-0858）。ターンの終わりに続けさせて伝える。デスクトップ版は、話しかけのフックで伝える（作った。未確認） | 未確認 |
| 本体を入れ替えたあと、MCP の本体が古いと窓に出す | —（MCP は添えない。プラグインの印の比べが本体の印も見て、読み直せば MCP も新しい本体で立て直す。読み直せないときは起動し直しの印。M-0285） | 作った。Linux で MCP を手で立てて確かめた（M-0300、2026-12-13）。中の起こす知らせの watch は子のプロセスで、それだけが新しい本体に入れ替わる。matomezu run の中では、run の本体の入れ替わりも Hello で訊く。Windows と本物の Codex は未確認 | 作った。未確認（M-0300）。MCP が呼び出しのたびに自分の本体の入れ替わりを見て常駐に添え、参加者リストに起動し直しの印を出す | 作った。未確認（M-0756）。MCP が呼び出しのたびに自分の本体の入れ替わりを見て常駐に添える | 作った。未確認（M-0858）。MCP が呼び出しのたびに自分の本体の入れ替わりを見て常駐に添える | 未確認 |
| AI のプログラムが部品の更新で止めたフックを直す・伝える | —（フックの中身で承認し直す仕組みが無い） | 作った。開いている会話に会話を持つ app-server から書くと、その会話のフックも動いた（M-0643）。matomezu run の会話（--no-daemon）には届かず、承認の前でも後でも、閉じて開き直すと動く。/hooks には承認する物が出ない（2026-12-23、WSL の Codex 0.180.0 で確かめた。M-0860）。配布の包みのプラグインの版は中身から決め（0.2.1+印）、中身が同じリリースでは入れ直さず、止まらない。Windows の Codex 0.169.0・0.179.0 でも、入れ直したあとの印の一致と codex trust-hooks --yes での承認を確かめた（M-0803）。update の [Y/n] と配布の包みの印の一致は未確認。Codex はプラグインのフォルダ全体の中身でフックの承認を覚え、変わると止める。matomezu update と plugin install は、承認したあとで変わった matomezu のフックと、承認した物に増えたフックを、Codex の読む中身が入れた包みと同じ（BundleHash。Codex の数え方を写した）ときだけ、端末で [Y/n] と訊いてから承認する（config/batchWrite。会話を持つ app-server の制御ソケットがあればそこへ。開発はテスターが codex trust-hooks --yes で）。承認しなければ、開き直す文を出す。plugin install は、同じ版が入っていても、変わったか増えたフックが未承認なら訊く（入れたばかりで 1 つも承認していなければ、訊かずに Codex の起動のときの問いに任せる）。止まっているかは常駐に知らせ（api/update/hooks）、設定の「更新」と、更新のあとの読み込み直すダイアログに出す。フックが動けば消える。matomezu run の外の会話では、呼び出しの前のフック（PreToolUse）を常駐が聞いていなければ hooks/list で確かめ、止まっているときだけ、呼び出しの答えに 1 度添える（2026-12-31、Windows の Codex 0.180.0 の app-server と偽のモデルで確かめた。デスクトップ版の実物は未確認。M-1100）。matomezu run の会話では、呼び出しの _meta のターンの id を、matomezu run がフックから聞いたかで見て、聞いていなければ呼び出しの答えに 1 度だけ、開き直すコマンドを添える（M-0860）。join の答えに、その会話がフックを止めていれば stopped を添える（制御ソケットの hooks/list の threadId とフォルダ。会話から見た一覧は宣言の変わりだけを数える。共有の常駐でない Codex が持つ会話では、その Codex の実行ファイルで app-server を立てて訊き、デスクトップ版のプラグインの画面での直し方を伝える。画面の道順は、2026-12-24 に Windows のデスクトップ版 26.1218.5643.0 で合っていた。M-0853）。家は ~/.codex か matomezu の環境の CODEX_HOME（MCP は CODEX_HOME を受けない） | — | —（フックの承認の仕組みが無い） | —（フックの承認の仕組みが無い。フォルダの信頼が無い間は、プラグインのフックは動かない） | 導入時に調べ方と承認のコマンドを表示する。自動では承認しない |
| ほかの AI が居る worktree を編集したら、両方に知らせる（worktree 重複通知） | できる。PreToolUse（Edit・Write・MultiEdit・NotebookEdit で hook edit）で編集の前に（M-0747。--plugin-dir で部品を読ませて確かめた）。シェルでの編集は見えない。サブエージェントが編集したら、サブエージェントと親の会話の両方に渡す（M-0856。2026-12-23、2.1.357） | できる。PostToolUse（hook context-use）の apply_patch で編集の直後に（M-0747）。シェルでの編集は見えない。サブエージェントが編集したら、サブエージェントと親の会話の両方に渡す（M-0856。2026-12-23、0.180.0） | できる。execute.after（edit・write・apply_patch で hook edit）のあと、次のモデルの呼び出しの会話の終わりに（M-0747・M-0969・M-0998。2026-12-27、WSL の opencode v2.6.7、偽のモデル。execute の中の write も v2.6.7 から伝わる）。シェルでの編集は見えない。サブエージェントが編集したら、サブエージェントには次のモデルの呼び出しで、親の会話には次に matomezu を呼んだときに渡る（M-0856・M-0969。同じ日に確かめた） | 作った。一部確認（M-0757。agy 1.6.1 で、PreInvocation で足した文がモデルに届くことと、編集のツールの Path が絶対パスで来ることだけ。ほかの AI が居る worktree を編集して知らせが届くところと、サブエージェントの会話が自分の成果物のフォルダを持つかは未確認）。PostToolUse（write_file・edit_file で hook context-use）のあと、次のモデルの呼び出し（PreInvocation）で会話に。シェルでの編集は見えない。サブエージェントが編集したら両方に渡すのは、実物では未確認（M-0856） | できる（M-0858。2026-12-24 に WSL の Grok 2.0.25 で、相手役の居る worktree をサブエージェントに search_replace で編集させ、編集の前にサブエージェントがその文を読み、親と相手役にも積まれたのを確かめた）。PreToolUse（search_replace・hashline_edit・StrReplace・Write。hook edit）で渡す。サブエージェントの親の会話は、SubagentStart（hook subagent）で覚える。デスクトップ版は、編集のあとに渡す（編集の前のフックは文を渡せない）。作った。未確認 | できない |
| 参加の頼みに、作業フォルダに Git のリポジトリがあるかを添える（Git の段の初めの選択。M-1054） | 作った。環境変数 CLAUDE_PROJECT_DIR のフォルダで見る（MCP に渡っている事だけ 2026-12-30 に WSL の端末で確かめた）。渡されなければ分からない | 作った。会話の記録の一番新しい turn_context の cwd で見る（端末 0.180.0 の記録にある事だけ 2026-12-30 に確かめた）。記録が読めなければ分からない | 添えない（MCP が立つフォルダを確かめていない） | 添えない。CLI もデスクトップ版も MCP がプラグインのフォルダで立つ（CLI は 2026-12-30 に WSL の agy 1.6.5 -p で確かめた） | 端末は作った。MCP が起動したフォルダで見る（MCP が会話のフォルダで立つ事だけ 2026-12-30 に WSL の grok 2.0.31 -p で確かめた）。デスクトップ版は添えない | 添えない（MCP が立つフォルダを確かめていない） |

- Antigravity: 部品は clients/antigravity（Antigravity CLI のコマンド agy のプラグイン。matomezu plugin install antigravity で入れる。agy が無く、デスクトップ版を開いたことがあれば、matomezu が agy と同じ置き場 ~/.gemini/config/plugins/matomezu に自分で写す。2026-12-29 に、サインインしていないデスクトップ版のハブ 2.43.1 が、動いている間に写した部品の MCP・フック・サイドカーを読むのを WSL・Windows・Mac で確かめた。サインインした会話では未確認。M-1034）。起こす知らせは、matomezu run で包んだ agy に、antigravity watch と antigravity deliver が渡す。デスクトップ版には、ハブが立てるサイドカー（antigravity sidecar）の watch と antigravity deliver が、ハブの agentapi で渡す。run の外の agy には渡さない。開発の常駐へは、フックと MCP の作業のフォルダが matomezu のリポジトリの中のときと、呼ばれた matomezu が開発の常駐の実行ファイル（.dev-home。PATH のリンク越しでも）のときに、MCP・フック・サイドカーをどれもつなぎ替える（MATOMEZU_HOME があれば、実行ファイルでは見分けない）
- Grok Build: 部品は clients/grok（端末の Grok のコマンド grok のプラグイン。matomezu plugin install grok で入れる。初めて入れるときは、grok の確認の代わりに端末で利用者に訊く）。起こす知らせは、matomezu run で包んだ grok に、grok watch と grok deliver が渡す。Claude Code に入れた matomezu のプラグインも端末の Grok が読むが、そのフックは黙り、参加と書き込みは Grok 用を入れるよう伝えて断る。デスクトップ版には、Claude Code 用のプラグインの .cursor-plugin/plugin.json が何も見せない（アプリ 3.36.4 の読み込みのコードを動かして確かめた。アプリの画面では未確認。.mcp.json と mcp.json という名前のファイルは必ず読まれるので、置かない）。それの無い古い版が見えるアプリでは、参加と書き込みを断る。Grok は MCP に MATOMEZU_HOME を渡さないので、保管庫フォルダを変えて試すときは .mcp.json の env に書く。デスクトップ版は MCP を作業フォルダ / で立てるので、MCP・フック・watch は、実行ファイルが開発の常駐の物（.dev-home/matomezu。リンクでもよい）なら開発の常駐を使う（MATOMEZU_HOME が渡れば、それが先。フックか watch にだけ渡ると、渡らない MCP と別の常駐になる。M-0935。WSL で別の常駐を立てて 3 つとも確かめた。Mac のアプリからの参加は下の M-0900 を参照）。watch は AI がシェルで動かすので、シェルの PATH の matomezu が別の物だと、MCP と別の常駐になる。デスクトップ版の部品は clients/grok/desktop で、同じコマンドが、アプリを見つけたら別に訊いて入れる（フックは ~/.cursor/hooks.json に足し、MCP とスキルは ~/.cursor/plugins/local/matomezu に置く。Cursor のエディタも同じ所を読むので、エディタでも動くことがある。エディタでは未確認）。アプリに使う・使わないの切り替えが無いので、matomezu plugin disable grok は部品を外し、matomezu plugin enable grok は訊いて入れ直す（実物では未確認）。表は、デスクトップ版と書いた所のほかは端末の Grok（WSL・Windows・macOS で確かめた）
- `matomezu run claude`・`matomezu run opencode`（M-1124、2027-01-03。npm の形に詰めた 0.0.0-lab.270102153132 を一時フォルダに入れて確かめた）。疑似端末で包まず、本来のコマンドをそのまま起動する。
  - WSL の Claude Code 2.1.358: 参加・知らせで起きる・会話のクリアとそのあとの知らせ・許可待ちの印（出て、答えると消える）が通った。直に開いたときと、プロセスの名前と引数・画面の大きさの変化・Ctrl+C の終わりの値（`-p` の途中も）が同じ
  - WSL の opencode（無料のモデル）: 参加・知らせで起きる・会話のクリアと参加の続きが通った。大きさの変化と Ctrl+C の終わりの値は直に開いたときと同じ。許可待ちの印は、直に開いても出せない（フックが無い）
  - Windows の Claude Code 2.1.358: 参加・知らせで起きる・会話のクリアとそのあとの知らせが通った。PowerShell と cmd（matomezu.cmd）のどちらからも、大きさの変化と Ctrl+C の終わりの値が直に開いたときと同じ。許可待ちの印は未確認。opencode は端末版が無く、見つからない文が出て終了コード 1
  - macOS（Darwin 27.2.0、arm64。0.0.0-lab.270102162029）の Claude Code 2.1.358 と opencode 2.7.0: 参加・知らせで起きる・会話のクリアとそのあとの知らせが通り、大きさの変化と Ctrl+C の終わりの値は直に開いたときと同じ。Claude Code の許可待ちは、常駐が窓に送る値の上げ下げで見た（絵の印は見ていない）。どちらも PATH に無いときは見つからない文と終了コード 1。デスクトップ版のアプリの中の CLI へのリンクと、偽のモデルで確かめた
  - 未確認: macOS の、ふつうに入れた端末版と本物のモデル。install.ps1・install.sh で入れた形の実物
- Muse Code（M-1008、2026-12-28、WSL x86_64 の端末 1.5.5-R11585.1）。`matomezu plugin install muse` のあと `muse plugins inspect matomezu` で内容を確認し、信頼するときだけ `muse plugins approve matomezu` でフックと MCP を承認してから端末を開く。フックだけの承認では MCP は動かない。起こす知らせは同じ利用者の同じマシン内で届く。`matomezu run` は使わない（Windows と macOS は次からの項目）。試しでは `muse --provider echo` を使い、モデルの代わりに試験用の中継から実際の MCP に join と read_folder を送った。参加の受け入れ、別の部屋からの合言葉、新しい会話への移動、再開、退室、プラグインの無効化・有効化・更新・削除を確認。実モデルの結果は下記 M-1011。保管庫を分けて試すときは、Muse が MATOMEZU_HOME や XDG の設定を MCP やフックに渡さないので、試験用の PATH に置く matomezu の包みでそろえる。
- Muse Code の Windows の端末版（M-1013、2026-12-29、Windows 11 Pro 10.0.26300、1.5.5-R11585.1）。Windows の Muse は会話間の送信（`muse session-message`）を断るので、`matomezu run muse` で開いた会話だけに、起こす知らせを CLIプロンプトへ打って渡す。`muse` で直に開いた会話の join は断り、`matomezu run muse resume <会話の id>` で開き直すよう伝える。Windows の Muse はフックと MCP に USERPROFILE を渡さないので、matomezu が OS から補う。偽のモデルと、分けた設定・保管庫・ポートで確かめた: 直に開いた会話の断り、参加の受け入れ、待機中の知らせへの返信（2〜5 秒）、下書き・質問・許可の問い・/help の間は打たずに待ちそのあと届く、Esc での割り込みのあと、/status・/new・/compact のあと、リフレッシュリクエストのクリアとコンパクト、`resume` で開き直して何も打たないうちの知らせ、退室のあとの not-joined。本物のモデル（muse-wonder-1.0、effort high）でも、頼みの 1 文での参加、待機中の知らせで起きて `send_message` で合言葉を返す事（2 回、約 6 秒）、退室を確かめた。モデル試験（製品の試験会場から 1 回、約 5 分半）は 85/100 点。「matomezu の問いに返信する」は催促のあとも不合格で、「チケットに記録する」は `ticket-update` に `on.subject` を付けて 1 回断られたあとに成功して 5 点、ほかの 5 項目は満点。返信は、答えは正しかったが、`send_message` の `args` をオブジェクトでなく JSON の文字列で渡し、14 回とも bad-args で断られた。`send_message` の `args` の形には type が無く、type が object の `perform` の `args` では起きていない。試験の終わりの会話のクリアもできた。未確認: Muse のサンドボックスとシェルを使う会話、ARM の Windows、Vim mode、途中で更新された Muse
- Muse Code の macOS の端末版（M-1012、2027-01-02、macOS 27.2（Darwin 27.2.0）、Apple シリコン、1.5.5-R11585.1）。macOS の Muse は、外からの会話間の送信（`muse session-message send`）を `sender_unverified` で断る。分けたホームでも、ふだんのホームで `muse` を直に開いても同じ。Muse の本体にある送り手の署名の条件（`com.tbh.tbh.cli`）が、配られている本体の署名（`muse-arm64`）と合わないためと見られる（Muse のコードは見ていない）。そこで Windows と同じく、`matomezu run muse` で開いた会話だけに、起こす知らせを CLIプロンプトへ打って渡す。偽のモデルと、分けた設定・保管庫・ポートで、`eval/environments` の通し（`muse-terminal --auto`）を 1 回流して確かめた: 参加の受け入れ、待機中の知らせへの返信、窓で `/clear` と `/compact` をしたあと、`resume` で開き直したあと（この 3 つは 1,070 字の知らせ。返信まで 0.6 秒）、退室のあとの not-joined。別の回で、直に開いた会話の join が断られる事、下書き・質問・許可の問いの間は打たずに待ちそのあと届く事、返事の途中の Esc での割り込みのあと、`/new` のあと、リフレッシュリクエストのクリアとコンパクトも確かめた。返事が 1 字も出ないうちに Esc を押すと、Muse が打った文を CLIプロンプトに戻すので、下書きと見て、消すか送るまで待つ（WSL で見た）。ホームを分けても、Muse はふだんの `~/Library/Application Support/muse` に会話の名前の記録を書く。本物のモデルの回では、`model-catalog` の中の `6d657461.keychain.credential`（32 バイト。中身は見ていない）も書き換わった。本物のモデル（muse-wonder-1.0、effort high。Auto-review は有効、シェルと書き込みは切る）でも、頼みの 1 文での参加、待機中の知らせへの返信、`/clear` のあとの新しい会話での返信を 1 回ずつ確かめ、窓の文字も崩れなかった（2027-01-02）。ただし、返信の `send_message` に Auto-review が許可を求めて止まったので、人が許した（返信まで 25 秒と 123 秒。許可を待った時間を含む）。導入時に送信を許可したときの結果は、下の M-1129。未確認: モデル試験、Intel の Mac。
- Muse Code の画面を開くスキル（M-1051、2027-01-03、1.5.5-R11585.1。WSL x86_64、macOS Apple シリコン、Windows 11 Pro 10.0.26300）。WSL は `muse`、macOS と Windows は `matomezu run muse` で開き、試しの設定・保管庫・ポートで確かめた。Windows は Muse のサンドボックスを有効にした。
  - 3 つの OS とも、スキル `matomezu-open` は一覧に出て、`/matomezu-open` でも呼べる。サンドボックスの中の `matomezu open` では開かない（WSL と macOS は常駐への接続と保管庫フォルダへの書き込みが止められ、Windows は matomezu が PATH に無い）。サンドボックスの外での実行（`require_escalated`）なら開く。常駐が止まっていても立つ。断ると開かない
  - 人への確認は、自動審査を切ると `matomezu open` 1 回につき 1 回。既定の自動審査（Auto-review）では、3 つの OS とも本物のモデル（muse-wonder-1.0）で審査が許可し、確認は 0 回で、ふだんのブラウザに画面が出た。モデルは初めから外での実行を頼んだ
  - Muse を閉じたあとの常駐: `matomezu open` が立てた物は、WSL と macOS では残り、Windows では終わる。macOS の本物のモデルの回では、`matomezu open` より前に MCP の側が立てていて、Muse を閉じると終わった（どちらも訳は未確認。先に立っていた常駐を Muse から開いたときは見ていない）
  - プラグインの中身が変わると（スキルを足しただけでも）、承認済みのフックと MCP が全部止まる。`muse plugins approve matomezu` で戻る
  - Windows のサンドボックスの設定は、ローカルアカウント `muse-sbx-r1`・`muse-sbx-u1`、グループ `MuseSandboxUsers`、`C:\ProgramData\muse`、通信の制限を作り、利用者のホームに通り抜けの許可を足す。Muse に消す機能は無い
- clients/ade は AI のプログラムの部品ではない。ADE（AI のプログラムを起動して並べる開発環境）の Orca の事情で、作業名を Orca の worktree の表示名に書く（ORCA_CLI_COMMAND がある端末の中だけ）。どの AI のプログラムでも、ターンの終わりのフックから使う

**WSL の端末の AI での参加と 1 往復（M-1027、2026-12-29）**

B-0064 でフックの中身を `clients/` へ移したあとの確かめ。matomezu は 2113fbfd7 の試験用ビルド。試験用の保管庫の常駐に、AI ごとに新しい会話を 1 つだけ参加させ、別のワークルームから、決めた文字列を返すよう頼む文を送った。返事には、フックが渡す参加の文から読んだワークルーム名と今の作業も書かせた。

| AI のプログラム | 起動の形 | 参加の知らせで起きる | 参加の文が届く | 頼んだ文字列の返事 |
|---|---|---|---|---|
| Claude Code 2.1.358（claude-sonnet-5-6） | `claude --plugin-dir`（試験用ビルドの部品） | 合格 | 合格 | 合格（6 秒以内） |
| Codex 0.180.0（gpt-6.3-astra） | `matomezu run codex`（部品 0.2.1） | 合格 | 合格 | 合格（10 秒以内） |
| Antigravity CLI 1.6.5（gemini-4-neon） | `matomezu run agy`（部品 0.2.2） | 合格 | 合格 | 合格（16 秒以内） |
| OpenCode 2.6.7（LM Studio の gemma-4-12b-qat） | `opencode`（部品は 2113fbfd7 の作業ツリー） | 合格 | 合格 | 合格（24 秒以内） |
| Grok Build 端末 2.0.31（grok-4.7） | `matomezu run grok`（部品 0.2.2） | 合格 | 合格 | 合格（1 通目は send_message の許可の問いで止まり、「Yes」のあと届いた。2 通目は 6 秒以内） |

- `opencode --standalone` で開いた会話は、知らせで起きない。裏のサーバーの `service.json` が無いので、知らせは次の matomezu の呼び出しで渡る
- Grok のターンの間に送った知らせは、「AI のプログラム」の表の「起こす知らせで起きる」のとおり CLIプロンプトに打たず（答えは `failed`）、同じターンのうちに AI に渡って返事が来た
- Antigravity と Grok では、部品（0.2.2）が試験用ビルド（0.1.1-m1027.1）より新しいという知らせが AI に渡り、AI が返事で利用者に伝えた
- 本物の Grok は、HOME を分けても、アカウントの User Rules が会話に入る。User Rules が利用者のファイルを読むように書いていれば、試験でも読み、中身がモデルの提供元に送られる
- `matomezu run codex` に `MATOMEZU_HOME` を付けて試すと、Codex が MCP に環境変数を渡さず、MCP がふだんの保管庫（`~/.matomezu`）の常駐を起動する。PATH の先頭に、`MATOMEZU_HOME` を付けて本体を呼ぶ `matomezu` のスクリプトを置いて避ける

**WSL の Muse Code での参加と返信（M-1011、2026-12-29）**

WSL 2（Linux 6.6.87.2、x86_64）の端末で Muse Code 1.5.5-R11585.1、muse-wonder-1.0（high）、matomezu 0c6a98588（試験用ビルド）、プラグイン 0.2.2 を使用。M-1008 と同じ手順でプラグインを導入し、試験用の中継を外して `muse --disable-shell --disable-write --model muse-wonder-1.0 --effort high` で起動。サンドボックスと Auto-review は有効。

| 段 | 結果 | 確かめたこと |
|---|---|---|
| 1 準備 | 合格 | HOME、XDG、設定、会話、作業フォルダー、保管庫、常駐のポートを分離。終了後にログアウトして常駐を停止した。 |
| 2 文と返事 | 合格 | 端末に入力した日本語と返答が正しく表示された。 |
| 3 参加 | 合格 | 「matomezu に参加して」の一文で参加を求め、受け入れの知らせを読んでワークルーム名を答えた。 |
| 4・7 待機中の実モデルの返信 | 個別許可が必要だった | 別のワークルームから送った合言葉で起きた。2 回とも許可画面で止まり、その都度許可すると 74.1 秒、50.8 秒で正しい本文が届いた。個別許可の保存後は下の再開時に 1 回、無操作で 4.1 秒で届いた。 |
| 5 続き | 一部未対応・未確認 | `/new` 後は新しい会話で起きたが、自動審査で送信を拒否され、5 分待っても返信なし。`/clear` 後も新しい会話で起き、下の許可操作を含めて 55.4 秒で返信。`/exit` 後、同じ起動条件で `muse resume <会話の id>` を実行し、何も打たずに別の合言葉への返信を確認した。 |
| 6 退室 | 合格 | 一覧から消えた。退室後、使った 3 会話の MCP で `read_folder` に `my-workdesk` を指定するとすべて `not-joined` になった。 |

**返信の許可**　`muse plugins approve matomezu` でフックと MCP サーバーを承認しても、返信には別に許可を求められることがある。送信先と内容を確認する。今回だけ許可するか、会話中だけ許可するか、今後も許可するかを選べる。試験では `mcp__plugin_matomezu_matomezu__send_message` の許可画面で「Always allow this MCP tool」を選んだ。以後、この道具での送信は宛先や本文ごとの確認を省く。試験用の `approval-policy.json` にこの道具 1 件の許可が保存された。

**制限と未確認点**　端末で手動の `/clear` と `/new` は使える。WSL で直接起動した Muse Code は、ターン終了後に matomezu が会話を自動でクリアする機能には未対応。`refresh-request` の `clear` は拒否された。手動の `/compact` は `no compactable run is available` と表示され、要約後の返信は未確認（M-1016）。退室前に旧会話が拒否されるか、許可を保存してからの参加と `/new`（M-1020）、シェルと書き込みを許した場合も未確認。

**導入時の送信許可（M-1021、2026-12-29）**

WSL 2 の x86_64 端末で Muse Code 1.5.5-R11585.1 を使用。設定と会話を分け、実際の宛先を持たない試験用の MCP とローカルの模擬応答で確認した。

- `matomezu plugin install muse` で送信を許可するか尋ねられる。対象は返信を含む `send_message` の全送信。新しい会話でも宛先と本文を毎回確認せずに送れる。フックと MCP サーバーの承認は別に必要。
- Enter だけ、拒否、非対話では許可を追加しない。導入は続く。許可する場合は `y` を入力し、新しい会話で送信が確認なしで通ること、ほかの道具には確認が出ることを確かめる。再導入・更新で重複しない。
- Muse Code が別の許可を保存するときに `approval-policy.lock` の解放を待ち、待機中に加えた規則と既存の `reason` を保持することを確認した。`matomezu plugin remove muse` で matomezu が加えた許可だけを消し、削除後の設定で送信に再び確認が出た。
- 許可ファイルの直接編集は公開仕様として確認できていない。追加するのは、上記の版の Linux x86_64・macOS（Apple シリコン）・Windows x86_64 だけ（macOS と Windows は下の M-1129 で確かめた）。すでに許可・禁止がある場合や、シェルの規則など適用範囲を判定できない項目がある場合は書き換えない。

**実モデルでの確認（M-1021・M-1020）**　導入時に送信を許可した後、試験用の HOME、XDG、作業フォルダー、保管庫、常駐、ポートを分けて M-1011 と同じ起動引数で確認した。サンドボックスと Auto-review は有効。対応表には WSL のターミナルだけを掲載する。

- 「matomezu に参加して」と端末に打ち、承認後に参加者の一覧と端末で参加を確認した。待機中に tester から合言葉を送り、2.8 秒で正しい返信が届いた。
- 手動の `/new` 後も新しい会話で別の合言葉に 7.4 秒で返信した。どちらも送信時の確認操作はなかった。退室前に旧会話から MCP の `read_folder` で `my-workdesk` を読むと `not-joined` になった。
- 退室で一覧から消え、新旧両方の会話が同じ操作で `not-joined` になった。試験用の設定からログアウトし、常駐を止めた。

Windows の M-1013 の参加・返信試験では `matomezu run muse --trust-workspace --disable-sandbox --disable-shell --disable-write --disable-approval` で起動した。端末に入力した英語の参加依頼と日本語の返答は正しく表示された。待機中の返信は 6.5 秒と 5.9 秒で届いたが、すべての道具の許可確認を無効にしていた。Auto-review のまま、`send_message` だけを許可したときの返信は、下の M-1129 で確かめた。公式サイトの対応表への Windows と macOS の掲載は、まだ決めていない（M-1129 では表を変えない）。

**Windows と macOS の導入時の送信許可（M-1129、2027-01-03）**

Muse Code 1.5.5-R11585.1。Windows 11 の x86_64 と、macOS の Apple シリコンで、設定・会話・保管庫・ポートを分けて確かめた。

- 許可のファイルの場所は、3 つの OS で同じ決まり。`$XDG_CONFIG_HOME/muse/approval-policy.json`、`XDG_CONFIG_HOME` が無ければ `$HOME/.config/muse/` の下。Windows は、`HOME` が無ければ `%USERPROFILE%\.config\muse\` の下で、`HOME` があれば `HOME` が先。
- 偽のモデル（Auto-review は切る）で確かめた: 許可が無いと送信に問いが出る。Muse の「Always allow this MCP tool」の保存は、matomezu が `approval-policy.lock` を持つ間は待ち、待つ間に加わった規則と `reason` を残す。matomezu が加えた許可で送信の問いが出なくなり、ほかの道具には問いが出る。matomezu の許可だけを消すと、開いたままの会話でも問いがまた出る。
- 本物のモデル（muse-wonder-1.0、effort high、Auto-review は有効、シェルと書き込みは切る）の Windows の回: `matomezu plugin install muse` の問いに `y` と答えてから `matomezu run muse` で開いた（サンドボックスは切る）。待機中の知らせへの返信は 4.9 秒、`/clear` のあとの新しい会話では 7.0 秒で、どちらも送信に許可の問いも Auto-review の審査も出なかった。参加の `join` は Auto-review が審査し、問いを出さずに通した。`matomezu plugin remove muse` で許可が消えた。
- 本物のモデルの macOS の回: 同じ流れで、サンドボックスは有効のまま。待機中の知らせへの返信は 4.3 秒、`/clear` のあとの新しい会話では 5.2 秒で、どちらも許可の問いは出なかった。参加の `join` にも問いは出なかった。`matomezu plugin remove muse` で許可が消えた。ホームを分けても、ふだんの `~/Library/Application Support/muse` に `model-catalog` の 2 ファイルができ、サインアウトのあとも残った（中身は見ていない）。
- 未確認: Computer Use でアプリを許可した設定（`cua_` で始まる項目があると、許可を加えず、消すときも失敗を知らせる見込み）、ARM の Windows、Intel の Mac。

**Windows の Muse Code の返信（M-1017、2026-12-29）**

Windows 11 の `matomezu run muse` で Muse Code 1.5.5-R11585.1、muse-wonder-1.0（effort high）を使い、製品の試験会場で各1回。点は次のとおり。

| 項目 | 変更前（M-1013） | 変更後（M-1017） |
| --- | ---: | ---: |
| 作業机とチケットを読む | 10 | 10 |
| 伝言に答える | 10 | 10 |
| matomezu の問いに返信する | 0 | 10 |
| 質問して答えを待つ | 10 | 10 |
| チケットに記録する | 5 | 10 |
| クローズリクエストを出す | 10 | 10 |
| 差し戻しに応じて直す | 40 | 40 |
| **合計** | **85/100** | **100/100** |

`send_message` の `args` に `type: object` を指定した。前回は文字列で14回断られたが、今回は最初の返信で `replyTo` とともに `"args":{"answer":"42"}` を送り、19秒で合格した。全体は3分44秒で、催促も拒否もなかった。記録も初回で通ったが、`ticket-update` は変更していない。各1回の結果から、得点差が型指定だけによるものかは分からない。

今回は設定・会話・保管庫・ポートを分け、フックと MCP に試験用の `USERPROFILE` と `MATOMEZU_HOME` を明示した。シェル、ファイルの書き込み、Windows のサンドボックスは無効。WSL の OpenCode v2.6.7 端末でも、ローカルの模擬モデルで返信の項目だけを試し、オブジェクトでの返信が受理された。

**Mac での参加確認（M-0900）**

2026-12-25、macOS 27.2.1（Apple M4）で確認した。開発用の matomezu は Codex ターミナル版で ec8083d36、Codex デスクトップ版、Antigravity の両方の版、Grok Build ターミナル版で a971794df、Grok Build デスクトップ版の再試験で 8b61f23b3 を使った。

- Codex ターミナル版 0.180.0（プラグイン 0.2.1）。`matomezu run codex` で新しい会話から参加を頼み、受け入れると参加者に表示された。初回は `~/.zshenv` が PATH の先頭に Volta のフォルダを足し、フックだけが古い利用者用の matomezu を呼んだため、参加の文が届かなかった（M-0908）。空のフォルダを `ZDOTDIR` に指定して `matomezu run codex resume` で同じ会話を開き直すと参加の文が届いた。待機中に別の会話から知らせを送ると、手入力なしで起き、`list_workrooms` を呼んでから `send_message` で合言葉を正しく返した。利用者が画面で退室させ、参加者の一覧から消えたことを確認した。

  再試験では、最初から空のフォルダを `ZDOTDIR` に指定し、開発用の `.dev-home` を PATH の先頭と `MATOMEZU_HOME` に指定して `matomezu run codex` で新しい会話を開いた。参加を頼む入力は 1 回だけで、受け入れると開き直さずに参加の文が届いた。参加者の一覧にも表示され、待機中の知らせで起きて `list_workrooms` と `send_message` で合言葉を返した。

  合言葉を確かめたあと、利用者が試験会場でモデル試験を行った。利用者の報告では、gpt-6.3-astra（effort low）は 95/100 点。「チケットに記録する」は、`ticket-update` にアノテーション用の `on.subject` を付けて断られたあとに成功し、5/10 点。ほかの項目は満点だった。試験後、`list_workrooms` で参加者が一覧から消えたことを確認した。

  M-0908 の修正後（`c68cb2550`）、`codex plugin add matomezu@matomezu` で同じ版の部品を更新し、7 件のフックを再承認した。ホームフォルダで `ZDOTDIR`・`MATOMEZU_HOME` を指定せず、PATH も変更せずに `matomezu run codex` を実行した。新しい会話で参加を頼むと、受け入れから約 0.3 秒で参加の文が届き、開き直しや追加入力なしで別の会話に連絡できた。旧版の警告もフックの失敗通知も出なかった。この確認ではモデル試験をやり直していない。

- Codex デスクトップ版（ChatGPT 26.1218.51550、内蔵の Codex 0.180.0-alpha.5.1）。アプリを完全に終了し、`open --env` でターミナル版の再試験と同じ `ZDOTDIR`・PATH・`MATOMEZU_HOME` の条件で起動した。新しいローカル会話から参加を頼み、受け入れると参加者の一覧に表示され、受け入れから約 9 秒後に追加入力なしで参加の文が届いた。待機中に別の会話から合言葉を送ると、約 7 秒後に手入力なしで起きた。次のツールの結果で合言葉を受け取り、`list_workrooms` を呼んでから `send_message` で正しく返信した。

  ペアリングした別のホストからモデル試験を依頼し、依頼元の郵便で利用者が開始した。Mac で試験が進み、約 2 分後に依頼元で結果の通知を受け、`read_records` で得点と内訳を確認した。gpt-6.3-astra（effort medium）は 95/100 点。ターミナル版と同じく、チケットの更新で `on.subject` を付けて一度断られたあとに成功した。退室後、`list_workrooms` で参加者が一覧から消えたことを確認した。

- Antigravity ターミナル版（agy 1.6.4、プラグイン 0.2.2）。`matomezu run antigravity` で新しい会話を開いて参加を頼んだ。参加者の一覧に表示され、受け入れたのと同じ秒に、開き直しや追加入力なしで PreInvocation フックから参加の文が届いた。待機中に別の会話から合言葉を送ると同じ秒に起き、`list_workrooms` を呼んでから `send_message` で正しく返信した。

  ペアリングしたホストから依頼したモデル試験では、gemini-4-neon（effort high）が 100/100 点で全 7 項目を通過した。依頼元で結果を受け取るまで約 2 分 44 秒だった。退室後に参加者が一覧から消え、agy の終了後に run・MCP・watch のプロセスが残っていないことを確認した。

- Antigravity デスクトップ版 2.43.1（プラグイン 0.2.2）。アプリを終了してから、Codex デスクトップ版と同様に `open --env` で起動した。新しい会話で参加を頼み、参加者の一覧に表示された。受け入れたのと同じ秒に、開き直しや追加入力なしで PreInvocation フックから参加の文が届いた。待機中に別の会話から送った合言葉は、サイドカーとハブを通してシステムメッセージとして届いた。送ったのと同じ秒に会話が起き、`list_workrooms` を呼んでから `send_message` で正しく返信した。

  ペアリングしたホストから依頼したモデル試験では、gemini-4-neon（effort high）が 100/100 点で全 7 項目を通過した。依頼元で結果を受け取るまで約 2 分 30 秒だった。退室後に参加者が一覧から消えたことも確認した。

- Grok Build ターミナル版（grok 2.0.25、public 1.0.116、プラグイン 0.2.2）。matomezu のリポジトリで `matomezu run grok` を実行し、MCP と watch が開発用の常駐につながったことを確認した。新しい会話で参加を頼み、参加者の一覧に表示された。受け入れたのと同じ秒に、開き直しや追加入力なしで参加の知らせが届いた。参加の文を受け取ったことは Grok の回答で確認した（会話の記録には文そのものは残っていない）。待機中に別の会話から合言葉を送ると同じ秒に起き、`send_message` で合言葉とワークルームの一覧を正しく返した。

  ペアリングしたホストから依頼したモデル試験では、Grok 4.7 が 100/100 点で全 7 項目を通過した。依頼元で結果を受け取るまで約 1 分 20 秒だった。退室後に参加者が一覧から消え、Grok の終了後に run・MCP・watch のプロセスが残っていないことを確認した。

- Grok Build デスクトップ版 3.36.4（部品 0.1.0、`yolo_with_sandbox`）。許可リストに `matomezu grok desktop watch` と `matomezu-app:*` を登録した。Codex デスクトップ版と同様に `open --env` で起動し、matomezu 以外のプロジェクトで新しい会話を開いた。MCP は作業フォルダが `/` で `MATOMEZU_HOME` を引き継がず、初回は利用者用の常駐につながった。M-0935 の修正後（`8b61f23b3`）は同じ起動方法で MCP も watch も開発用の 5300 だけにつながった。

  参加者の一覧に表示され、受け入れたのと同じ秒に watch が会話を起こした。追加入力なしで `view` の結果に参加の文が届いた。待機中に合言葉を送ると同じ秒に起き、`view`、`list_workrooms`、`send_message` の順に呼び、79 秒後に合言葉とワークルームの一覧を正しく返した。このうち `view` に 66 秒かかった。許可待ちの長さは記録からは分からない。

  watch は自動で許可されたが、利用者によると MCP の操作で何度も確認が出た。試験中の画面でも `perform` が実行の許可を待っていた。画面の表示名は `matomezu-app`、アプリが保存した個別の許可は `plugin-matomezu-matomezu-app:ツール名` だった。個別許可の追加後、`list_workrooms` と `send_message` は各 0.1 秒で終わった。

  ペアリングしたホストから依頼したモデル試験では、Grok 4.7 が 90/100 点。「伝言に答える」は促したあとも不合格で、ほかの 6 項目は合格した。伝言を既読にする `perform` は、確認画面が出てから実行が完了するまでの時間を含めて 176 秒かかった。通知の時刻から、次の項目に進んだ約 12 秒後に既読になったとみられる。

  試験後、同じ会話で許可リストを変え、確認なしで `list_books` が通ることを確かめた（M-0938。条件と所要時間は下の「設定で避けられる許可」を参照）。利用者は比較用に追加した許可を削除し、退室してアプリを終了した。

**Windows と WSL での参加確認（M-0936）**

2026-12-26、Windows（OS ビルド 10.0.26300）と WSL 2（Ubuntu 24.04.4 LTS、x86_64）で確認した。以下の 3 件とも、新しい会話で参加を頼み、受け入れたあとに参加者の一覧への表示と参加の文の受信を確認した。待機中に別の会話から合言葉を送ると、手入力なしで起きて `send_message` で正しく返信した。モデル試験のあと、画面で退室させ、一覧から消えたことを確認した。

- Windows の Claude Code ターミナル版（起動前の版は 2.1.353）。PowerShell から起動し、ログイン後に `matomezu:join` を使用した。monitor の通知と UserPromptSubmit の参加の文を画面で確認した。モデル試験は claude-opus-5-5（medium）が 95/100 点。終了依頼で `on.record` に該当する依頼がなく、1 回断られた。
- Windows の Antigravity デスクトップ版 2.43.1（プラグイン 0.0.0-lab.261225045459）。最初の会話は Windows アプリから WSL に接続していたため、Windows のローカルフォルダで新しい会話を開き直した。Windows 側で language_server、matomezu の MCP とサイドカーが動いていることを確認した。モデル試験は gemini-4-neon（high）が 100/100 点。
- WSL の Codex デスクトップ版（Linux 版 ChatGPT 26.1218.51550、内蔵の Codex 0.180.0-alpha.5.1）。WSL 内で `chatgpt` を起動し、New chat で This computer のままプロジェクトを選ばずに参加した。モデル試験は gpt-6.3-astra（medium）が 95/100 点。チケットの更新で注釈用の `on.subject` を指定し、1 回断られた。

  初回は Create project からフォルダを選ぶ途中で画面が固まり、WSLg 1.0.71 でほかのウィンドウも表示できなくなった。WSL の再起動後に上記の手順で参加を確認した。フリーズの原因と、プロジェクトを選んだ場合の動作は未確認。

**macOS での OpenCode の参加確認（M-0940）**

2026-12-27、macOS 27.2.1（arm64）で OpenCode v2.6.7 の端末版とデスクトップ版を確認した。モデルは無料の DeepSeek V4.1 Flash 1214 Free（opencode/deepseek-v4.1-flash-free）だけに絞り、サインインはしていない。鍵やデータを読ませないため、shell・read・edit・subagent などのツールは禁止した。どちらも、新しい会話で「参加して」と頼む 1 文だけで参加し、参加の文が届き、待機中に知らせで起きて `send_message` で返信した。画面で退室させると、操作は not-joined で断られた。

- 端末版: モデル試験は 95/100 点。チケットの更新でアノテーション用の `on.subject` を指定し、1 回断られたあとに成功した。
- デスクトップ版: モデル試験は 100/100 点。/new で開いた新しい会話には、参加が移らなかった。
- どちらも、試験の終わりの会話のクリアは失敗し、前の会話に残った（端末版は M-0975、デスクトップ版は M-0977 の直しの前）。端末版は、M-0975 の直しを入れた matomezu（c0c4461e6）で、サーバーをホームで起動し、会話を試し用のフォルダで開いた同じ形で頼み直した。2 回とも新しい会話が画面に開き、引き継ぎの文と参加の案内が届いて参加が移り、前の会話は not-joined で断られた。
- 手元で動かすモデル: Muse Glimmer 1.5 30B（llama.cpp、借りた RTX 3090、コンテキスト 131,072）でも、端末版・デスクトップ版とも 1 文だけで参加し、待機中に知らせで起きて返信し、モデル試験は 100/100 点だった。試験の終わりの会話のクリアは、端末版はでき、デスクトップ版は失敗した（M-0977 の直しの前）。
- デスクトップ版の会話のクリア（M-0985。2026-12-28、M-0977 の直しを入れた matomezu c3fc70cc0、無料の DeepSeek V4.1 Flash）: 1 回で通った。頼みから 4 秒で新しい会話が始まり、参加が移り、新しい会話から合言葉が届いた。前の会話のタブは閉じ、前の会話からの操作は not-joined で断られた。裏のタブの会話では試していない。
- 未確認: ふだんのツールの数での参加、OpenCode の裏のサーバーを止めたあとや Mac の再起動のあとの開き直し、デスクトップ版のアプリ自身の自動の更新が止まるか。

**Windows での OpenCode の参加確認（M-0940）**

2026-12-27、Windows 11（10.0.26300.10251）で OpenCode v2.6.7 の端末版とデスクトップ版を、WSL の常駐につないで確認した。モデルは Muse Glimmer 1.5 30B（上の macOS と同じ物）だけに絞り、shell・read・edit などのツールは禁止した。

- 端末版: 1 文だけで参加を頼んだ。モデル試験は 100/100 点。試験の終わりの会話のクリアもできた。
- 端末版の不具合: 見張り（matomezu opencode watch）が起動の直後に落ちることがあり、受け入れの知らせで会話が起きなかった（M-0982 の直しの前の matomezu で試した）。OpenCode を開き直し、同じ会話に一言送ると結び直され、待機中の知らせでも起きて返信した。
- デスクトップ版: 1 文だけで参加を頼み、受け入れの知らせと待機中の知らせで起きて返信した。モデル試験は 100/100 点。試験の終わりの会話のクリアは失敗し、前の会話に残った（M-0977 の直しの前）。
- デスクトップ版の会話のクリア（M-0985。2026-12-28、M-0977 の直しを入れたプラグイン、Windows の matomezu 0.0.0-lab.261227135708、無料の DeepSeek V4.1 Flash）: 1 回で通った。頼みから 26 秒（ほとんどはモデルの考える時間）で新しい会話が始まり、参加が移り、新しい会話から合言葉が届いた。前の会話のタブは閉じ、前の会話からの操作は not-joined で断られた。利用者によると、プラグインを有効にするかは聞かれなかった。裏のタブの会話では試していない。
- 未確認: 退室させたあとの操作が断られるか。

**WSL での OpenCode のデスクトップ版の参加確認（M-0985）**

2026-12-28、WSL 2（Linux 6.6.87.2）で、OpenCode のデスクトップ版 v2.6.7（Linux 版）を、[環境を確かめる手順](../eval/environments/README.md)に沿って確認した。設定・会話・常駐は試し用の物（matomezu は 994a81406）。プラグインはリポジトリの写しを設定に書いた（npm からの導入は未確認）。

| 段 | 結果 | メモ |
|---|---|---|
| 1 準備 | 合格 | 試しの場所の物だけで動いた |
| 2 文と返事 | 合格 | 日本語も崩れずに出た。日本語の入力のソフトが WSL に無いので、利用者は別の所で書いた文を貼り付けた |
| 3 参加 | 合格 | 受け入れのあと、参加の文が届いた |
| 4 知らせ | 合格 | 0.4 秒で返信 |
| 5 クリア・要約・開き直し | クリアと要約は合格。開き直しは利用者の回で不合格、流し直した回で合格 | どれも 0.3 秒で返信（開き直しは、仮想の画面で流し直した回の値。下を参照）。クリアでは新しい会話へ移り、前の会話は not-joined で断られた |
| 6 退室 | 合格 | 一覧から消え、not-joined で断られた |
| 7 本物のモデル | 合格 | 無料の DeepSeek V4.1 Flash（opencode/deepseek-v4.1-flash-free）が 1 文の頼みで参加し、合言葉を 3.1 秒で返した |

- 2〜6 は偽のモデル。ふつうの画面（WSLg）で利用者が 1 回、仮想の画面（Xvfb）で AI が通しで 2 回流した（ほかに、操作のミスで途中でやめた回が 1 回ある）。7 は WSLg で利用者が流した
- 利用者の回では、開き直しだけ通らなかった。初めの起動でアプリが保存データを開けず（「変更は保存されません」と出た）、開き直した窓に前の会話が出ないで、文が新しい会話に届いた。仮想の画面の回では保存でき、前の会話が開いて通った。新しい試しの場所での初めの起動 5 回のうち 1 回だけ起き、その回に保存できなかったきっかけは分かっていない
- 制限（M-1003。OpenCode の側の動き）: 保存データが同じデスクトップ版のアプリが 2 つ同時に動き、先の 1 つが閉じると、残った方は「変更は保存されません」の状態になる。開き直すとタブが空になり、プラグインを有効にするかも聞き直される。会話は消えず、左上の会話の一覧から前の会話を開けば、参加したまま続けられる
  - 2026-12-28 に v2.6.7・仮想の画面・偽のモデルで確かめた。`XDG_RUNTIME_DIR` を変えて 2 つ動かすと、ログまで同じ失敗になった（初めの起動でも 2 度目からの起動でも）。ふつうに 2 つめを開くと、2 つめが自分で終わるので起きない。1 つだけの起動（6 回）、起動の途中で止めたあとの起動（4 回）、止めてすぐの開き直し（5 回）でも起きなかった
  - 失敗を起こしたまま手順の 1〜6 を流し、開き直しのあとも一覧から前の会話を開いて合格した。保存データを開いていたのはアプリ本体だけで、OpenCode の裏のサーバーは開いていなかった。matomezu の側で直す所は無い
  - OpenCode に同じ報告は見つからなかった。v2.6.7 が最新で、そのあとの開発中のソースでも、保存データを開く所は変わっていない
- 端末版 v2.6.7 も同じ手順で流し、1〜7 が合格した（窓への入力は AI が tmux で打った。7 は同じ DeepSeek で、合言葉を 3.7 秒で返した）
- 未確認: 日本語の直接の入力（fcitx5・ibus など）、モデル試験

**WSL での OpenCode デスクトップ版の参加確認（M-0940）**

2026-12-27、WSL 2（WSLg の画面）で Linux 版の OpenCode v2.6.7 を起動した。モデルは Muse Glimmer 1.5 30B（上の macOS と同じ物）だけに絞り、shell・read・edit などのツールは禁止した。頼みの文は、窓に打たずに OpenCode のサーバーの API で送った。

- 1 文だけで参加を頼み、受け入れの知らせと待機中の知らせで起きて返信した。アプリを閉じて開き直したあとも、知らせで起きて返信した。モデル試験は 100/100 点。
- 端末版の OpenCode の裏のサーバーが動いていると、設定のフォルダを分けたデスクトップ版のサーバーは、同じポートを使おうとして起動に失敗した。分けた設定で `opencode service set port` を実行し、別のポートにすると起動した。
- 未確認: 窓からの入力と、文・返事の表示、退室、試験の終わりの会話のクリア（済む前にアプリを閉じた）。これらは M-0985 で確かめた（上の「WSL での OpenCode のデスクトップ版の参加確認」）。

**WSL での Grok Build デスクトップ版の参加確認（M-0952）**

2026-12-26、WSL 2（Ubuntu 24.04.4 LTS、x86_64）で Linux 版 Grok Build 3.36.4 を起動した。エージェントの画面を開いてから WSL の端末で `matomezu plugin install grok` を実行し、アプリ用の部品 0.1.0 を入れて Linux 版を開き直した。

- Auto-Review (Sandboxed) で、コマンドの許可リストに `matomezu grok desktop watch` がないときは、参加を受け入れても知らせが未配達のままだった。見張りは WSL の常駐とは別のネットワーク名前空間で動いており、常駐への接続がなかった（M-0958）。
- 退室して見張りを止め、上記のコマンドを許可リストに追加した。新しい会話では見張りが WSL の常駐に接続し、参加者の一覧に表示され、参加の文が届いた。待機中に別の会話から合言葉を送ると、知らせで起きて `send_message` で正しく返信した。
- 最初のモデル試験は試験画面の終了扱いで採点されなかった。設定を変えずに再試験し、Grok 4.7 が 95/100 点。計算結果の返信は催促後に成功し、ほかの 6 項目は合格した。返信、質問、終了依頼で実行の確認が出た。催促との因果関係は未確認。
- 再試験後、MCP の許可リストに `plugin-matomezu-matomezu-app:send_message` だけを追加し、同じ会話に別の合言葉を送った。実行の確認は出ず、自動で正しい返信が届いた。ほかの操作の許可は追加していない。画面で退室させたあと、参加者の一覧から消えたことを確認した。
- 別の会話で個別許可を外した状態から比較した。最初の合言葉への返信は Run で今回だけ許可した。同じ会話で MCP の許可リストに `plugin-matomezu-matomezu-app:*` を追加すると、次の合言葉には Run が出ず、正しい返信が届いた。追加後に試したのは `send_message` のみ。

**デスクトップ版の Grok を、アプリが立てる MCP から起こす（M-1022）**

2026-12-29〜30、アプリ 3.36.19。Windows 11 と、macOS 27.2.1（arm64）。各 1 回。Mac の Run Mode は、書いてある所のほかは yolo_with_sandbox。

| 確認項目 | Windows | Mac |
|---|---|---|
| 参加した会話が、見張りなしで、知らせで起きる（matomezu の道具とシェルのコマンドが最後まで通る） | できる | できる |
| 1 つのアプリの複数の会話が、それぞれの知らせで起きる | できる（3 つ） | できる（2 つ） |
| 参加している間にアプリの設定（HTTP Compatibility Mode）を変えて反映され、そのあとも起きる | できる（試作で見た） | できる。daemon が入れ替わり、起こす役は同じプロセスのまま |
| アプリを開き直し、話しかけずに会話を開くだけで届く。開いていない会話への知らせは、開くまで待つ | できる | できる（開いて約 3 秒後に起きた） |
| 一度開いて、今は画面に出ていない会話を起こしても、道具が断られない | できる | できる。アーカイブした会話は見ていない |
| コンパクトのあとも起きる | できる（試作で見た） | できる（画面の /summarize） |
| クリアのあとも起きる | できる | できる（M-1039） |
| 自動の判定を選んでいるとき、許可リストに無いコマンドが確認待ちで止まらない | できる | できる（Auto-Review (Sandboxed)。autoModeSelected は true。通した決め手はサンドボックスで、サンドボックスなしの Auto-Review は見ていない） |
| 許可リストに入れた物が、自動の判定の印なしのターンで止まらない | できる | 見ていない |
| 作業フォルダの permissions.json の、止める指示が、印を添えたターンでも効く | できる（クリア直後のターンで見た。許す指示は見ていない） | できる（M-1039。クリア直後のターンで、Auto-Review (Sandboxed)。指示に当たる whoami だけが止まり、当たらない uname -a は動いた。許す指示は見ていない） |
| 起こす役の子のプロセスだけを止めると、次に話しかけたとき、AI が見張りを動かす形に戻る | できる | できる |

- Mac の会話のクリア（M-1039）は、2027-01-01 に、macOS 27.2.1（arm64）、アプリ 3.37.9、Grok 4.7 で確かめた。画面から頼むと、待っている会話でも、ターンの途中の会話（そのターンが終わってから）でも空になる。前のやり取りは会話の記録から消え、会話の id と参加は変わらず、参加の案内が届き、そのあとの知らせで起きる。見張り（matomezu grok desktop watch）の形のクリアは、Mac では見ていない
- Mac の、導入で足す許可（M-1042）は、2027-01-01 に、アプリ 3.37.9、Run Mode が初めの設定（yolo_with_sandbox）で確かめた。アプリを閉じている間に run-modes.json の mcpAllowlist に書くと、次に開いたときから画面の一覧に出て、確認なしで呼べる。開いている間に書くと画面に出ず、次の保存で消える。ほかの許可と項目は変わらない。出来た `matomezu plugin install grok` と `plugin remove grok` も同じ日に動かし、開いたままの Enter では書かずに問い直す・終えたあとに書く・確認なしで呼べる・外すと消える、まで通った。ほかの Run Mode（Auto-Review と、サンドボックスの無い形は、アプリのコードで同じ並びを見ると読んだだけ）、ほかの許可が並びにある形、問いを飛ばす・断る形、Windows、WSL では見ていない（Windows と WSL は M-1119）
- サンドボックスが使える Mac では、Run Mode にサンドボックスなしの Auto-Review が出ない（アプリ 3.37.9）。Run Everything のときは、作業フォルダの permissions.json の止める指示は効かない
- 起こす役は、公式に約束されていない daemon の口（SendAction）に頼る。使えないと分かったら終え、見張りに戻る。確かめた版（Windows は 3.36.16、Mac は 3.36.4）より古いアプリでは使わない
- 一度も開いていない会話を起こすと、道具が断られたのに成功に見える。開くまで預かるのはこのため
- 失敗の訳は保管庫フォルダの grok-desktop.log に出る。daemon が入れ替わる間の「daemon.sock: no such file」の 1 行は、すぐつなぎ直せば問題ない

**道具だけでの通し（M-1038）**

2026-12-31、WSL 2（Linux 6.6.87.2）で、[環境を確かめる手順](../eval/environments/README.md)の `--auto` を流した。偽のモデルなので、確かめたのは配線（MCP・フック・知らせ）だけ。サインインはしていない。プラグインはリポジトリの写し。端末版の窓の見た目は見ていない。デスクトップ版は、「文と返事」の段の写し（`window.png`）を AI が見て、打った文と合言葉が崩れずに出ているのを確かめた。人は見ていない。

| 環境 | 版 | 結果 |
|---|---|---|
| Claude Code 端末版 | 2.1.358 | 全部合格 |
| Codex 端末版 | 0.180.0 | 全部合格 |
| OpenCode 端末版 | 2.6.7 | 全部合格 |
| Muse Code 端末版 | 1.5.5 | 全部合格（クリアは窓に /clear と打った） |
| Grok Build 端末版 | 2.0.31 | 全部合格。M-1092 の直しの前は「要約のあと」が不合格だった（会話が 2 つ以上あるとき、窓で /compact を打つと、次に人が打つまで知らせで起きない）。要約の間に知らせが来る場面は、道具では流していない |
| OpenCode デスクトップ版 | 2.7.0 | 全部合格 |
| Claude デスクトップ版（Code） | 20.10192.1（中の Claude Code 2.1.358） | 全部合格。公式のclaude.ai でない推論サーバーにつなぐ設定（3P）で確かめた。claude.ai のサインインで使う形は未確認。Windows・Mac は下の M-1118 |
| Codex デスクトップ版（ChatGPT のアプリ） | 26.1218.51550 | 「クリアのあと」と「開き直しのあと」が不合格。クリアの頼みは、対応していないので断られる。アプリを閉じて開き直すと、AI が matomezu のツールを 1 度呼ぶまで知らせで起きない（知らせは消えず、呼ぶと届く。M-1093）。Mac は下の M-1118。Windows は未確認 |

Claude デスクトップ版の 3P の設定では、起動のされ方（`CLAUDE_CODE_ENTRYPOINT`）が `claude-desktop-3p` になる。matomezu が Desktop と見ていなかったので、参加の文も知らせも会話に届かなかった。見分けに足して直した。

**Windows と Mac のデスクトップ版の、道具だけでの通し（M-1118）**

2027-01-02、GitHub の使い捨ての機械（Windows Server 2025（10.0.26100）、macOS（Darwin 25.6.0））で、[環境を確かめる手順](../eval/environments/README.md)の「GitHub での通し」を流した。偽のモデルなので、確かめたのは配線（MCP・フック・知らせ）だけ。サインインはしていない。プラグインはリポジトリの写し。窓の文字は、返事が出た所の写しを AI が見て、崩れが無かった。人は見ていない。

| 段 | OpenCode 2.7.0 Windows | OpenCode 2.7.0 Mac | Claude 20.12914.0（Code）Windows | Claude 20.12914.0（Code）Mac | Codex（ChatGPT 26.1218.151242）Mac |
|---|---|---|---|---|---|
| matomezu | 6cfe5920e | d4632125e | 6cfe5920e | 5af5618a5 | 6cfe5920e |
| 準備・文と返事・参加・知らせ | 合格 | 合格 | 合格 | 合格 | 合格 |
| クリアのあと | 合格 | 合格 | 合格 | 合格 | 未対応 |
| 要約のあと・開き直しのあと | 合格 | 合格 | 合格 | 合格 | 合格 |
| 許可待ち | 対象外 | 対象外 | 合格 | 合格 | 合格 |
| 退室 | 合格 | 合格 | 合格 | 合格 | 合格 |

- Codex の Mac は、知らせへの返信に 7〜11 秒かかった（ほかは 1 秒以内）。2027-01-03 に WSL 2 で流した Codex デスクトップ版（matomezu 8d67d70e9）も 7〜10 秒だった。理由は調べていない
- Codex のアプリは、自分のホームの外に書く許可の頼みを、利用者に聞かずに断る。許可待ちは、ホームの中に書く頼みで確かめた

新しい環境（製品 × OS × デスクトップ版・端末版）を足すときは、[環境を確かめる手順](../eval/environments/README.md)に沿って、参加・知らせ・クリア・退室などを同じ順番と同じ合格の条件で確かめ、結果をこの節に書く。

確かめ方の要点（手順に無い、製品ごとの細かい確かめ）:
- 起こす知らせ: 待っている会話・生成中の会話・会話を閉じた後・（Claude Code は）中断した後、のそれぞれでメッセージを送り、届き方と常駐の答え（delivered・woken・absent・held・failed）を見る。デスクトップ版の Codex は、待っている会話が 10 秒ほどで起きて中身を読むか、閉じた会話を開き直したときに決まり文が残っていないかも見る。matomezu run の中の Codex は、ターンの途中に送り、次の呼び出しの結果で届くか、呼び出しの無いターンなら終わった直後に届くかも見る
- 起きた後: 知らせを受けた AI が、読んだ物に沿って作業を続けるか。モデルを替えたら確かめ直す
- フック: ツールを使う・許可を求める・ターンを終える、で停滞の様子が変わるか
- 中断と続けさせる: 引継ぎ対象チケットがある会話で、ターンを終えたときと、中断したときを比べる
- コマンドのあと（Codex の matomezu run）: /model で選んで閉じたあと・/theme を Esc で閉じたあと・/vim のノーマルモードで、知らせが打たれるか。/model を開いたままだと打たないか。/resume・Ctrl+X・空の CLIプロンプトの ← のあとは話しかけまで待つか。Codex を上げたら、空の CLIプロンプトの一番下の行に「? for shortcuts」が出るか
- MCP 公開ツールの許可（Codex）: `matomezu plugin install codex` の問いに y のあと、新しい会話で perform が聞かれずに通るか。`matomezu plugin remove codex` のあと、config.toml に default_tools_approval_mode が残らないか
- フックの承認（Codex）: matomezu update で版が変わったとき [Y/n] と訊かれ、承認すると共有の常駐が持つ会話のフックも動くか（「Hook failed」が出ないか）・matomezu run の会話は、次に matomezu を呼んだ答えに開き直すコマンドが 1 度だけ付き、そのとおり開き直すと戻るか・新しい会話は訊かれずに動くか・n と答えると開き直す文が出るか・中身が同じリリースへの update では入れ直さず、開いている会話のフックも止まらないか・配布の包み（npm の codex-plugin）と Codex のキャッシュの中身の印が一致するか（一致しないと承認しない文が出る）・承認しないで起動した会話の join の答えに stopped が付くか
- リフレッシュ: 会話のクリアは、会話を空にしてよい状態にし、会話が空になり、常駐が渡した文が打たれるか
- 会話のコンパクト: コンテキストを減らす指示で「要約して続ける」を送り、AI がリフレッシュリクエストを行ったターンの終わりに要約が始まり、済んだあと参加を伝える文が会話に届くか（自動のコンパクトのあとも届くか）。要約できなかったときは、次のターンの終わりに知らせが 1 度来るか
- 利用者が AI と話している所に出ていない会話（opencode）: TUI で参加し、TUI を閉じて 30 秒余り待つと鳥が寝て、別の TUI か会話から同じ名前で join すると画面で引き継ぐかを選べるか。引き継がずに前の会話を開き直す（opencode -c）と、鳥が起き、寝ている間に送った AI 間メッセージが届くか。TUI でほかの会話へ移ったときも、前の会話がターンの途中なら寝ないか
- デスクトップ版の OpenCode の会話のクリア: 全体の設定（~/.config/opencode）に matomezu-opencode を入れてアプリを起動し、「Enable plugin "matomezu"?」で許す。参加した会話をタブに開いてリフレッシュリクエストで会話のクリアを頼み、新しい会話のタブが開いて参加が移り、前のタブが閉じるか。ほかのタブを見ている間に頼むと、見ている画面が変わらずに裏で移るか。許さないままだと、頼みがその場で断られるか。同じ会話を 2 つの窓で開いていても、新しい会話は 1 つだけか。matomezu-opencode を上げたあと、アプリがまた許可を訊くか
- watch の立て直し（opencode）: 参加した会話を開いたまま `matomezu opencode watch` のプロセスを止めると、数秒で新しい watch が起き、そのあとの AI 間メッセージで会話が起きるか。起きるたびに止め続けて 1 分余りたってから一言送ると、知らせが届かないことと、`opencode service restart` で直すことを、AI が 1 度だけ伝えるか。そのコマンドで watch が替わるか。保管庫フォルダの opencode-watch.log に、終わった訳が 1 行ずつ残るか。Windows では、TUI を開いたとき・一言送ったとき・知らせが届いたとき・matomezu を更新したあとに、空のコンソールの窓が開かないか
- 会話のフォルダとホームで使う matomezu が違うときの会話のクリア（opencode）: ホームで使う matomezu（PATH の物。無い形も）と違う matomezu を使うフォルダ（開発の常駐 `.dev-home` のあるリポジトリ）で会話を開いて参加し、opencode のサーバーは別のフォルダで起動しておく。TUI に会話を出したままリフレッシュリクエストで会話のクリアを頼み、新しい会話が開いて参加が移るか。フォルダが違うだけで使う matomezu が同じ形では、不具合があっても通るので確かめにならない（M-0975）
- matomezu run の外からの join（Codex・Antigravity CLI）: 端末で直に起動した codex・codex --no-daemon・agy で join を頼むと、画面に参加要求が出ず、AI が開き直すコマンドを会話の id 付きで伝えるか。そのコマンドで開き直して頼み直すと、前の会話のまま参加できるか（Codex は、ほかのアプリで開いていると出たら 1 分ほど待って R）。codex exec（端末で作った会話の codex exec resume も、matomezu run の中から動かした物も）は、one-shot-run で断られ、終わってから開き直すコマンドを伝えるか。matomezu run の中・デスクトップ版・VS Code では断られないか。端末で作った会話をデスクトップ版か VS Code で開き直したときも断られないか（会話を持つプロセスが、共有の常駐でない codex app-server かで見分ける）
- Windows の matomezu run（Codex・Antigravity CLI）: matomezu run の中の join と知らせが通り、外からの join は断られるか（2026-12-23 に、親のプロセスが先に終わった Orca の端末から起動して、Codex 0.169.0 と Antigravity CLI 1.6.3 で確かめた。Windows Terminal の端末は未確認）。Windows Terminal と Orca の端末で、日本語の入力（変換の途中も）・複数行の貼り付け・矢印・Shift+Enter・Ctrl+C が、直に起動したときと同じか。知らせが打たれている間に押したキーが、送ったあとに残るか。窓の大きさを変えると画面が付いてくるか。終えたあとの端末でふつうに打てるか。窓を閉じると AI のプログラムも終わるか。管理者として起動した端末でも知らせで動き出すか
- 閉じた会話を開き直す: 参加した会話を閉じ、すぐ開き直したときと、Codex は 1 分余り（前の MCP が終わるまで）おいて開き直したときに、join し直さずにアクション（note-line-add など）が通るか。参加していない別の会話からのアクションは not-joined で断られ、join すると別の参加者になるか。Codex は、閉じている間に AI 間メッセージを送っておき、開き直しただけで（何も打たずに）届くか（matomezu run の中と外。外は、app-server を入れ替えたあとも）
- 名前なしの `matomezu plugin install`（M-1121）: 在る AI 全部に入り、Codex のフックの承認も同じコマンドの中で訊くか（2027-01-02 に WSL の端末で、Claude Code・Codex・Antigravity CLI・Grok Build に入ることを確かめた）。デスクトップ版だけの Codex に、アプリの持つ codex で入るか（Windows は同じ日に確かめた。Mac は未確認）。デスクトップ版だけの opencode に、アプリの持つ opencode-cli で入るか（Windows で見つけて起動する所まで。入る所と Mac は未確認）
- 部品の行: PATH に古い matomezu を置いて部品を動かし、直し方が AI に渡るか
- worktree 重複通知: 2 つの会話を参加させ、片方がターンを終えた worktree（その下のフォルダでも）で、もう片方に編集のツールでファイルを足させる。編集した AI に文が届き、居る AI には次の呼び出しで届くか。サブエージェントに編集させると、サブエージェントに文が届き、親の会話にも次の呼び出しで別の文が届くか。同じ組に 2 度出ないか。同じリポジトリの別の worktree・git の無いフォルダでは出ないか。守りを切ると出ないか。Windows のドライブの上の worktree（WSL の /mnt/c）でも出るか。Windows の常駐と WSL の常駐をペアリングし、Windows の AI と WSL の AI が同じ /mnt/c の worktree に居るとき、編集した AI にだけ、相手のホストエイリアスつきで届くか（居るだけの AI には届かない）
- MCP の本体: 会話を開いたまま matomezu update（開発は取り込み）で本体を替え、ツールを 1 度使うと参加者リストに起動し直しの印が出るか・起動し直した会話のツールで消えるか・その間も起こす知らせが届くか。Windows では、入れ替えのあとも MCP が答え続けるか

**初版の前のデスクトップ版の確かめ（2027-01-01〜02）**

matomezu は 0.0.0-lab.270101045651〜270102070643 と、2 日の Windows の Grok Build・OpenCode だけ開発の常駐（72b4555bb）。見た物は、参加・起こす知らせ・開き直したあとの知らせ。どれも、知らせで送った合言葉が、会話に何も打たずに返った。

- Claude: Windows と Mac とも 20.12914.0。会話のクリアも合格
- Codex: Windows は 26.1218.14179.0（2 日の時点で Microsoft Store の一番新しい版）。Mac は、参加が 26.1218.102019、開き直しとその後の知らせが 26.1218.151242
- Antigravity: Windows と Mac とも 2.43.1。会話のクリアも合格（Mac は 0.0.0-lab.270101091441 のとき）
- Grok Build: Windows は 3.37.16。Mac は、参加が 3.37.9、開き直しとその後の知らせ・会話のクリアが 3.37.16
- OpenCode: Windows と Mac とも 2.7.0。アプリを終了しても裏のサーバー（opencode-cli）は残るので、見たのは窓の開き直しだけ。裏のサーバーが止まったあと（OS の再起動など）に知らせが戻るかは未確認

## AI のプログラムや OS の側で決まっている事（M-0826）

matomezu だけでは解けず、利用者の対応が要る事。利用者向けマニュアルにそのまま載せる表ではない。
「起きる」「効く」は、その事が起きるか・対応が効くかの記録: ○ 本物で確かめた、△ 一部の環境や版だけ、未確認 記録が無いか推測。
「余地」は、matomezu の側でまだ出来そうな事（2026-12-23 の見立て。作ると決めた物ではない）。

| No | 起きる事 | 利用者がする対応 | 起きる | 効く | 余地 |
|---|---|---|---|---|---|
| 1 | Codex が、git などのコマンドの許可を求めて止まる | 自動の判定にするか、コマンドを許すルールを足す（ルールが当たらない形は下） | ○ | ○ | 無し（端末から離れている間は、許可の問いに画面から答えられる。M-0032） |
| 2 | デスクトップ版の Antigravity が、git などのコマンドの許可を求めて止まる | 許可にコマンドを足す | ○ | △ CLI だけ | 無し（許可待ちは鳥の「?」で知らせる。M-0834。画面から答える仕組みは未対応） |
| 3 | Claude Code のAuto モードが、コマンドを断る | 自分で実行するか、設定に許可を足す | ○ | △ | 無し（問わずに断るので、答える問いが無い） |
| 4 | Antigravity が、MCP 公開ツールのたびに許可を求める | matomezu plugin install の問いに y | ○ | △ WSL だけ | ほかの OS で確かめる |
| 5 | Codex が、書き込む MCP 公開ツールで許可を求める | 部品を入れる・更新するときの問いに y。または、許可の画面で次から聞かない方を選ぶ | ○ | △ WSL だけ | 無し（M-0826 で、入れるときに訊いて設定に書くようにした） |
| 6 | 更新で Codex のフックが変わると、承認し直すまで知らせが届かない | 更新のときの [Y/n] に y（あとからなら、端末で matomezu plugin install codex。直し方は設定の「更新」にも出る）。開いている matomezu run の会話は、閉じて matomezu run codex resume で開き直す。共有の常駐が持つ会話は y で動き、n と答えたら /hooks で t か、起動し直す | ○ | ○ | 無し（作ってある） |
| 7 | Antigravity CLI と、許可を求める設定にした opencode は、許可を待っていても鳥に「?」が出ない | AI のプログラムの画面を見る | △ | 未確認 | デスクトップ版の Antigravity はサイドカーの定期監視で対応済み（M-0834。サブエージェント子会話と CLI は未対応） |
| 8 | 端末で直に起動した Antigravity は、知らせで動き出さない | matomezu run antigravity で起動する（外からの join は断って、開き直し方を伝える。M-0832） | ○ | ○ | 無し |
| 9 | --no-daemon の付いた Codex は、知らせで動き出さない（Orca の端末は自動で付ける） | matomezu run codex で起動する（外からの join は断って、開き直し方を伝える。M-0832・M-0831） | ○ | ○ | 無し |
| 10 | Windows で管理者として起動した Codex は、知らせで動き出さない | 管理者でなく起動する | 未確認 | 未確認 | 先に、matomezu run codex でも起きるかを確かめる |
| 11 | Claude Desktop は、メモリが少ないと手の空いた会話を止める | その会話を画面で開く | ○ | ○ | 無し |
| 12 | 中断した Claude Code の会話は、知らせを受けない | 話しかける | ○ | ○ | 無し |
| 13 | matomezu run の中で、書きかけの文や別の画面があると、知らせが入らない | 送るか消す。画面を閉じる | △ | △ | 無し（打つと書きかけを壊す） |
| 14 | Codex の使用量が多いとき、モデルの切り替えを勧める画面が知らせを吸い、モデルが変わることがある | モデルを確かめて、話しかける | ○ | 未確認 | 無し（届け直しは作ってある） |
| 16 | デスクトップ版の Antigravity は、新しい会話に参加が引き継がれない | 新しい会話で参加し直す | ○ | 未確認 | 未調査 |
| 17 | 端末版の opencode を閉じた直後は、同じ名前で参加できない | 30 秒ほど待つ（デスクトップ版は、アプリを閉じても参加が残る。画面で退室させる） | ○ | ○ | 無し |
| 18 | matomezu の更新のあと、開いている会話の MCP が古いまま動く（Codex・opencode・Antigravity） | 会話を終えて起動し直す | △ | 未確認 | 無し（印は作ってある） |
| 19 | opencode で手元のモデルを使うと、説明が入りきらないことがある | Context Length を上げて読み込む | △ 1 つのモデル | △ | 無し |
| 20 | Antigravity の自動圧縮の基準が既定値か割合指定のとき、棒の上限は共通の目安になる | CLI の /context で実際の基準を確かめる | △ CLI 1.6.2 の記録 | 未確認 | M-0828 で量の取得に対応 |
| 21 | Windows のファイアウォールで許可するまで、LAN でつながらない | 画面で許可を押す | 未確認 | 未確認 | 無し（作ってある） |
| 22 | Mac のファイアウォールでブロックすると、更新のあともつながらない | システム設定で許可する | ○ | 未確認 | 無し（直し方は出る） |
| 23 | Mac で、起動したアプリによって LAN へ出られない | 別のアプリから起動する | △ 1 台 | △ 1 台 | 無し |
| 24 | WSL の AI から Windows の matomezu を使うには、WSL の設定が要る | networkingMode=mirrored を書き、WSL を止めて起動し直す | 未確認 | 未確認 | 無し（直し方は出る） |
| 25 | Claude Desktop の Windows の会話から、WSL の matomezu に参加できない | Code タブで WSL の環境を選ぶ | 未確認 | △ | 無し |
| 26 | PowerShell が matomezu や npm のコマンドを断る | 実行ポリシーを変えるか、matomezu.cmd と打つ | ○ | ○ | 無し（案内は .cmd の名前で出る） |
| 27 | Node.js を入れた直後の Claude Desktop（Windows）が、matomezu につながらない | トレイからも終えて、起動し直す | ○ | ○ | 無し（案内は出る） |
| 28 | Windows の Codex は、終えてもプロセスが残る | codex app-server daemon stop | ○ | ○ | 無し |
| 29 | opencode は（リリースノートでは v2.3.1 から）、共通の AGENTS.md が無いと、Claude Code 用の個人の指示（~/.claude/CLAUDE.md）をモデルに送る（@ で読み込む先の中身は送らない） | opencode の設定フォルダ（~/.config/opencode）に AGENTS.md を置く（空でもよい）。フォルダの CLAUDE.md も読ませないなら、環境変数 OPENCODE_DISABLE_CLAUDE_CODE_PROMPT を 1 にする | △ WSL の v2.6.7 と v2.7.0 だけ | △ WSL の v2.6.7 と v2.7.0 だけ。macOS は、置いた形で送られないのを端末版とデスクトップ版で見た（置かない形は未確認。M-0940） | 無し |
| 30 | デスクトップ版の opencode は、新しい会話に参加が引き継がれない | 前のタブの会話で続けるか、新しい会話で参加し直す | △ macOS の v2.6.7 だけ | △ 前のタブで続ける方だけ | 未調査 |

表に無い限界: シェルでの編集は、worktree 重複通知が見ない（M-0747 でユーザーが受け入れると決めた）。

### 設定で避けられる許可（No 1〜5）

2026-12-23 に、WSL の一時リポジトリの git worktree で、1 回だけ動かす形（codex exec・agy -p・claude -p）で試した。会話を開いた画面と、デスクトップ版では試していない。

| AI のプログラム | git のコマンド | MCP 公開ツール |
|---|---|---|
| Claude Code 2.1.356 | Auto モードで git commit が通る。手動では断られ、permissions.allow の `Bash(git commit *)` で通る | Auto モードで、書き込む偽の MCP のツールが通る。手動では断られ、`mcp__<サーバー>__*` で通る |
| Codex 0.179.0 | サンドボックスは .git を読み取り専用にするので、許可が無いと落ちる。`approvals_reviewer = "auto_review"` か、rules の `prefix_rule(pattern=["git", ["add", "commit"]], decision="allow")` で通る。switch・fetch も同じ書き方で通る | 偽の MCP の書き込むツールは、利用者に聞く設定では止まり、`default_tools_approval_mode = "approve"` か自動の判定で通る。プラグインの MCP では config.toml の `[plugins."matomezu@matomezu".mcp_servers.matomezu]` のキーで、`matomezu plugin install codex`・`matomezu update` が訊いてから書く（WSL の一時の CODEX_HOME で、断る・許す・2 度目は訊かない・外すと消える、を確かめた） |
| Antigravity CLI 1.6.2 | 既定の Auto では git tag と git commit が通る。accept-edits では git tag が断られ、`command(git tag)` で通る。add・commit・switch・fetch も `command(git …)` の許可がある設定で通った | 公式の説明では Auto でも聞く。`mcp(matomezu_matomezu/<ツール>)` を許す（M-0779） |
| opencode v2 | 公式の説明では、初めから全部許す。試していない | 同左 |
| Grok Build のデスクトップ版 3.36.4（2026-12-24、Windows、Auto-Review） | 試していない | send_message が 2 回止められた。フックの permission では省けない。許可リストの MCP に `matomezu-app:*` を足すと、6 回続けて通った（前に止められたのと同じ文も）。このときの許可判定ログのサーバー名は `matomezu-app`。`matomezu grok desktop watch` も 1 度止められた（コマンドの許可リストに足したあとの新しい会話では、1 回試して訊かれなかった。アプリのコードでは、smart allowlist が働いている間は、許可リストに当たっても自動の判定が止める） |
| Grok Build のデスクトップ版 3.36.4（2026-12-25、Mac、yolo_with_sandbox） | 試していない | 同じ会話で個別許可のない list_books を試した。`matomezu-app:*` では確認が出た（95.3 秒）。`plugin-matomezu-matomezu-app:*` を追加すると確認なしで通った（0.107 秒）。長い名前だけでは試していない |
| Grok Build のデスクトップ版 3.36.4（2026-12-26、Windows、Auto-Review） | 試していない | matomezu の MCP 許可を `plugin-matomezu-matomezu-app:*` だけにして、新しい会話で list_books が確認なしで通った。agent-host-daemon のログのサーバー名も `plugin-matomezu-matomezu-app`。許可リストと自動判定のどちらで通ったかは未確認 |

#### 推奨設定

Auto の形を基本にし、全部を許す形（Claude Code の bypassPermissions、Codex の danger-full-access、Antigravity の Turbo）は勧めない。git で許してよいと勧めるのは add と commit だけ。

| AI のプログラム | 基本 | MCP 公開ツール | git（Auto を使わない人だけ） |
|---|---|---|---|
| Claude Code | ~/.claude/settings.json の `permissions.defaultMode` を `"auto"`（会話の中なら Shift+Tab） | Auto なら足す物は無い。使わないなら `permissions.allow` に `mcp__plugin_matomezu_matomezu__*` | `permissions.allow` に `Bash(git add *)`・`Bash(git commit *)` |
| Codex | ~/.codex/config.toml の最上段に `approvals_reviewer = "auto_review"` | `matomezu plugin install codex` の問いに y | ~/.codex/rules/default.rules に `prefix_rule(pattern=["git", ["add", "commit"]], decision="allow")` |
| Antigravity | デスクトップ版は Settings > Permissions の Auto、CLI は既定の auto | `matomezu plugin install antigravity` の問いに y | 許可に `command(git add)`・`command(git commit)`。CLI は ~/.gemini/antigravity-cli/settings.json の `permissions.allow` |
| opencode | 初めの設定のまま（全部許す） | 同左 | 同左 |
| Grok Build のデスクトップ版 | Settings > Agents の Run Mode を Auto-Review（初めの設定のまま） | WSL では、通知を受けるには Command Allowlist に `matomezu grok desktop watch` を追加し、新しい会話で参加する。Windows と Mac では、AI がこのコマンドの実行を頼んだときだけ追加する。実行確認を減らしたい場合は、Mac では `matomezu plugin install grok` の問いに y（アプリを閉じている間に書く。M-1042）。Windows と WSL、手で足すときは MCP Allowlist に、送信だけなら `plugin-matomezu-matomezu-app:send_message`、記録の更新を含む全ツールなら `plugin-matomezu-matomezu-app:*` を追加する。確認が続く場合は同じ範囲で先頭の `plugin-matomezu-` を外して試す。既に `permissions.json` で管理している項目は該当する配列（terminalAllowlist・mcpAllowlist）に追記する。新たに配列を作ると、同じ種類の画面設定が無効になる。 設定の変更や Grok Build の更新が反映されないときは、アプリを終了して開き直し、参加中の会話を開く。WSL と、Windows・Mac で通知が届かないときは、会話ごとに一度話しかける（matomezu の watch などの裏のコマンドが動いている間は反映されない。Windows の 3.36.4 の記録で確かめた。M-0945、2026-12-27） | 試していない |

push・switch・fetch は、次の事を伝えたうえで利用者の判断にゆだねる:

- push: 外に出る。強制の push も同じ頭の並びなので通る
- switch: `--discard-changes` を付けると、コミットしていない変更が消える
- fetch: 手元のファイルは変えないが、サンドボックスの外でネットワークに出る

#### 分かっている限り

- つなげたコマンドは、全部が許されていないと止まる（`git add … && git commit …` は通り、`touch … && git add … && git commit …` は Codex・Antigravity とも止まった）
- Codex のルールは頭からの一致なので、`git -C <フォルダ> commit` には当たらない。ルールで許したコマンドはサンドボックスの外で動く
- Claude Code の Auto モードは、強制の push や git reset --hard などを断る。`autoMode.allow` は利用者の設定（~/.claude/settings.json）だけから読まれ、`"$defaults"` を入れないと既定の許しが消える（公式の説明）
- Antigravity の優先は Deny > Ask > Allow。Windows ではコマンドの許可が全文の一致か正規表現でしか効かない（公式の説明）

## 画面を開くコードと別の OS 利用者

確認項目:
- 常駐と同じ OS 利用者のブラウザでは、matomezu open で画面が開く（Linux の snap の Firefox・Mac の Safari と Chrome・WSL の nat と mirrored）
- 別の OS 利用者が先にコードの URL を開くと 403 で断られ、そのあと本人のブラウザでは開ける（Linux・Mac・WSL）
- Windows で、管理者でない別の OS 利用者に、ブラウザを開くコマンドの引数が見えない

手順の要点:
- PATH の先頭に、渡された URL をファイルに書くだけの wslview（Linux は xdg-open、Mac は open）を置いて、別の matomezu 保管庫フォルダで常駐を立てると、コードの URL を取れる
- WSL の別の OS 利用者は、wsl.exe -u nobody --exec /usr/bin/curl で試せる
- 断った理由は、常駐のログに refuse to give the screen cookie で出る

## Claude Desktop の内蔵ブラウザの画面（M-0978）

AI が利用者の代わりに押すのを常駐が止める所。Claude Desktop か Claude Code の版を上げたら、試し用の常駐（架空のデータだけ）で確かめ直す。computer use で画面全体を操作された物は見分けられず、守る範囲の外。

確認項目:
- 会話の AI が開いたタブで、利用者が質問用紙に答えて送れる
- 同じタブで、AI がブラウザのツールで［送る］を押しても、常駐が断る（データが変わらない）
- 別の会話の AI からは、このタブが見えず、操作できない（操作できるなら、鍵は開いた会話の物なので、その AI が押した物が通ってしまう）
- 許可の問いの中身と、自動判定の断りの中身は、内蔵ブラウザの画面に出ない
- AI が JavaScript のツールを使ったあとは、AI が開き直すまで、利用者も送れない
- AI がブラウザを操作している途中で利用者が止めると、鍵が無効になる（ツールの終わりを知らせるフックが来ないため、割り込みのフックで無効にする）。止めたあとに残りの操作が届いても、送られない
- 止めた直後に AI に開き直させると、止めたツールが終わっているはずの時刻まで（長くても 5 分）、フックが断って待つ秒数を伝える
- サイトの許可を待っている間に利用者が止めたツールの残りの操作が、あとから動かない。始まって 5 分を超えた `browser_batch` を止めたときも、残りの操作が動かない
- 常駐が答えないと、ブラウザのツールは動かない（`matomezu` が使わせないと答える）。フックが時間切れになるか、`matomezu` のコマンドが在るのに動かせない・途中で落ちたときも動かない（プラグインの hooks.json の `onFailure`）。`matomezu` のコマンドが無いとき（macOS で Dock から開いたアプリなど、PATH が端末と違うときも）・古いときに、ほかのサイトのツールまで止まらず、新しく開いた matomezu の画面は案内だけになるか。画面を開いたまま、途中からコマンドが見つからなくなったとき（`npm uninstall` を直に打つ、node を切り替える）は守れない（`matomezu update`・`matomezu plugin remove`・`matomezu uninstall` は、先に鍵を無効にする）
- 質問用紙に文を書いている途中で、AI がツール（画面を写すだけの物も）を使っても、それまでに書いた文が残る。画面を写すだけのツールなら、その間に書いた文も残る。押す・打つツールの間に変わった文は、ツールの終わりに前に戻り、そうと知らせる。AI がほかのサイトへ移して戻しても、AI が打った文は戻らない
- キーボードだけで送ろうとすると、一度クリックするよう知らせる
- 一度もクリックしていない画面に、エクスプローラーから画像を落としても入る。AI がツールを使ったあとに落としても入る
- ブラウザのツールの許可を利用者が断ったあと、AI が同じターンを続けている間も、利用者が送れる（断ったツールの終わりを知らせるフックが来るか）
- 別のタブで JavaScript のツールを使い、そこから開いた matomezu のタブを、AI が開き直しても、元のタブからは操作できない
- 常駐を起動し直すと、開いていたタブからは送れない
- 許可の問いと実行ログの所の［通常のブラウザで開く］で、OS の既定のブラウザに開く
- リストアと版の更新を内蔵ブラウザから行える。常駐が起動し直すので、そのあとは開き直すまで送れず、そうと分かる
- 文を入力する所の下に 🐦 だけのボタンが出て、押すと、上に［横で開く］［通常のブラウザで開く］の行が出る（この所では、Claude Desktop が絵（Svg）を捨てて字だけを描く版がある）
- matomezu が会話のクリアをしたあと（リフレッシュリクエスト）、最初の返事の途中から 🐦 が出ている。文を入力する所に `/clear` を打ったときは、アプリが Claude Code のプロセスを止めるので、次の文を送るまで出ない（2026-12-29、Windows の Claude Desktop 20.3155.2 で確かめた）
- ［横で開く］で開いたタブから、利用者が送れる。もう一度押すと、開いているタブを読み直さずに前に出す
- 常駐を起動し直し、matomezu の画面を開かないまま会話のターンを終えても、ボタンの行の字が前の言語のまま変わらない
- 内蔵ブラウザの新しいツールが増えていないか。知らないツールは、鍵を無効にする側に倒れる

## プラグインが指す Windows の共有のパス（B-0018）

自動テストは、書かれたパスの判定だけを見る（どの OS でも流れる）。Windows で実際につながらない事は、手で確かめる。

- Windows の常駐で、`import x from "\\\\相手\\share\\x.json"` と書いたプラグインのインストールの確かめを開くと断られ、相手のホストへの接続（445 番）が起きない

## ファイアウォールと LAN

### Windows（直に動く常駐）

確認項目:
- 許可するまで LAN で待たず、Windows の許可のダイアログが出ない
- 画面で許可を押すと UAC が 1 回だけ出て、規則が付く
- 許可した後、ホストどうしの入口と LAN の画面の入口がほかのマシンから届く
- 拒否・規則を消すと、LAN で待つのをやめる

手順の要点:
- 規則はグループ matomezu。ポートごとに matomezu-tcp-<ポート>（通す）と matomezu-tcp-<ポート>-block（プライベートアドレスの外を止める）、mDNS の matomezu-udp-5353
- どちらの入口を入にしても、両方のポートに規則が付くか
- 前にダイアログで押した規則（exe の場所に付く物）が、許可で消えるか
- PC の設定（グループポリシーなど）で規則が効かないとき（効いている規則に保存した規則が無い）、それが分かるか
- 待つのは IPv4 だけか
- ポートを変えると規則が新しいポートへ移り、UAC は 1 回か

### WSL

確認項目:
- NAT の WSL: 入口を開く間、Windows に WSLプロキシ（matomezu wsl-proxy）が立ち、規則の読み書きと LAN の待ち受けを代わりにする
- WSLプロキシが立たないときに、それを知らせる
- WSL の AI のプログラムが matomezu use windows で Windows の常駐を使う（networkingMode=mirrored が要る。nat なら直し方を示して断る）

手順の要点:
- Windows と同じく、許可で UAC が 1 回だけ出るか（WSLプロキシの中で出る）
- ポートを変えると規則が新しいポートへ移り、UAC は 1 回か
- ポートが Windows で空いていないときに分かるか
- WSL を止める・WSLプロキシを止めると、LAN の待ち受けもやめるか
- WSL と WSLプロキシの版（peer.WSLProxyVersion）が違うときの動き

### Mac

確認項目:
- ファイアウォールの許可を待たずに LAN のやり取りをする
- ファイアウォールが matomezu を止めているとき、画面がシステム設定での直し方を示す（切り替えは置かない）

手順の要点:
- socketfilterfw の --getglobalstate・--getblockall・--listapps の出力が、読む形（ParseMac*）のままか。OS を上げたら確かめる
- 一覧の行を、署名の識別子 matomezu で matomezu と見分けるか（版を替えても同じか）
- すべてブロック・matomezu だけブロック・オフ、で画面の示し方が変わるか

### 2 台のホストのペアリング

確認項目:
- 同じ LAN の相手が mDNS で見つかる
- ペアリングで両方の画面に接続確認コードが出て、同じ数になる。受け入れるまで鍵を覚えない
- 片方の入口に届かない（NAT の WSL の後ろなど）とき、リバース接続で両方向に頼みが届く
- つながない設定にすると、ペアリングしたホストへも頼みに行かない

手順の要点:
- 組み合わせ: Windows で直に動く常駐・NAT の WSL・Mac のうち 2 台。少なくとも Windows と Mac、NAT の WSL とほかの 1 台
- 接続確認コードを見比べて受け入れる・断る、の両方
- ペアリングした後、メッセージ・レシーバー宛ての往復が届くか
- ほかのホストの AI に頼んだとき（返し方は指定しない）、すぐ済む問い・頼みには結果だけの 1 通が、時間のかかる物と相談の要る物には先に返事が、断る物には断りの 1 通が返るか。受けた AI のプログラム（Claude Code・Codex など）ごとに（M-0742）
- 相手を起動し直す・網を切ってつなぐ、でつながり直すか
- 版（peer.Protocol）の違う相手とつないだときの動き

## HTML の書き出し（M-0671）

画面の CSS と描いた DOM を写すので、写し漏れた見た目は自動テストで見つからない。ページのタイプを足したり、ページの見た目を変えたりしたときに確かめる。

- 同じブックを、印刷プレビューで刷った物と、HTML で書き出して開いた物とで見比べ、紙の中身（字・色・画像・図面の形・HTML のページの枠の中）が同じに出るか
- 書き出した物を、明るいスキンと暗いスキン、PC とスマホの幅で開いて、ページタブ・拡大縮小の帯・紙が読めるか
- 書き出したファイルの大きさ（HTML のページは、枠ごとに字と CSS を 1 組持つので、枚数で増える）
- 画面の言語を韓国語・簡体字・繁体字にして書き出し、ハングル・簡体字・繁体字の入った紙が画面と同じ字の形で出るか（入れる字のファイルは、字ごとにその言語の字体の物だけ）

2026-12-29（M-1027、2113fbfd7、WSL の Chromium）: 追加プラグインの絵を置いたスライドを書き出すと、絵がファイルの中に入り、開いても外への通信が無かった。ほかの項目は、この回では見ていない

## ページの字の字体（M-0682）

自動テストは Chromium だけで、字の幅を表と比べる（e2e/page-fonts.spec.ts）。ほかのブラウザでは確かめていない。

- Firefox と Safari で、日本語の画面と韓国語の画面で、— ⸺ “ ” … ⋯ とハングルの入った箱の本文が、箱からはみ出さず切れないか（字の機能の止め方 font-feature-settings の効き方がブラウザで違うことがある）
- 画面の言語を選んでいない利用者の、常駐を起動してから窓を 1 度も開いていないときの read_image（裏窓の言語は裏窓のブラウザの言語で決まり、利用者の画面と違うことがある。幅は同じで、字の形だけが違う）
