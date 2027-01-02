// Package server は matomezu の常駐の HTTP サーバー。下の口は 127.0.0.1 で待つ。
// ほかに、利用者の設定で開く待ち受けが 2 つある: LAN の画面の入口（lan_screen.go。「画面から」の口と、画面のファイルと POST /cookie/code だけを通す）と、ホストどうしの入口（hosts.go）。
//
//	/                     画面（ビルドした web/dist）。そのほかの API に当たらない道はファイルとして配る
//	GET  /api/ping        {"version", "pid"} 立っているかの確認                                  … 要合言葉
//	POST /api/stop        常駐を止める                                                          … 要合言葉
//	GET  /api/data        （?client= に窓の id を添えると、その窓が中身を持たないページの page はページメタだけの行。窓の接続が無ければ全ページの中身を返す） {"pages": [{"id", "page", "version"}], "folders": [{"id", "folder", "version"}], "settings", "annotations": {ページの id: [...]}, "records": {種類: {id: レコード}}, "counters": {種類: {区切り: 次の番号}}, "plugins": [{"id", "version", "title", "description", "ui", "css", "disabled", "installed"}], "enabledPlugins": [{"id", "version"}]（このホストの有効のプラグイン。ビルトインプラグインの版は常駐の版。SetBuild の前は無い）, "participantCalls": {参加者の id: 最後に呼ばれた時刻}, "participantReady": [準備中でない参加者の id], "recordedCalls": {役 recorded-calls のレコードの id: [呼び出し]（recorded_calls.go）}, "participantLive": {参加者の id: 様子（participant_note.go の participantLive。"model"・"branch"・"wake"・"waitingWakes" など）}, "update": 新しい版の確かめの結果（update.go の UpdateStatus。SetUpdateCheck の前は無い）, "aiPrograms": [{"id", "title", "command", "asksHookTrust", "trustTip"}]（部品を配る AI のプログラムと、入れるコマンド。ai_programs.go。SetAIPrograms の前は無い）, "host": ホストどうしの入口の様子（hosts.go の HostStatus。SetHostEntrance の前は無い）, "unreadableBooks": [{"code", "plugin", "params"}]（読めないブックの warning。ゴミ箱の中も入り、読めない物のフォルダの中は入らない。行と同じ時点の物）, "pluginProblems": {"dropped": [{"id", "folder"}], "owners": {読めない物のフォルダの直下の物の id: [プラグインの id]}, "warned": [プラグインの id], "unmet": {プラグインの id: [足りない依存先]}}（設定画面の追加プラグインの行に出す問題。plugin_problems.go）, "pluginClosures": {プラグインの id: [依存先の id]}（画面が、追加プラグインごとにビルトインプラグインと依存先だけで見た目を組めるかを確かめる。plugin.Closures）, "recordAnnotations": [{"subject", "id", "annotations"}]（アノテーションの有るレコード。ビジターの窓には、見せる種類のレコードの見せる種類の物だけ）, "bookAnnotations": {ブックかブックの外のバインダの id: [...]}（ビジターの窓には、見せるブックの見せる種類の物だけ）, "migrated": [{"plugin", "pages"}]（起動したときに版を移し替えたページの数。client を添えて最初に読んだ窓にだけ）} 置いてあるブック（ゴミ箱のブックも）と設定、
//	                      ブックごとのアノテーション、レコード（郵便も）と番号の表、追加プラグイン（ui と css は画面が読む道。css は無ければ空）  … 画面から
//	GET  /api/plugins/{id}/ui.js   追加プラグイン id（道の 1 段に包む）の、画面で import() する JS（道には ?v= で追加プラグインの版を付けて配る）  … 画面から
//	GET  /api/plugins/{id}/ui.css  追加プラグイン id の CSS                                                                          … 画面から
//	GET  /api/plugins/{id}/files/{path...}  追加プラグイン id のフォルダの files/ の中のファイル（plugin_files.go。無効の物は配らない）   … 画面から
//	POST /api/plugins/install   {"source", "downgrade"} インストール元 source（plugin_source.go の plugin.Source）から取って保管庫フォルダの plugins に写して入れる（入れてあれば入れ替える。無効に戻す。
//	                      古い版は downgrade のときだけ）。{"ok", "id"} か {"ok": false, "reason"}  … 要合言葉
//	POST /api/plugins/uninstall {"id"} 入れた追加プラグインを外し、写した物を消す（有効の設定とアノテーションからも消す）。{"ok"} か {"ok": false, "reason"}  … 要合言葉
//	GET  /api/plugins     入れた追加プラグインの様子（plugin.State の並び。足した順、そのあとに立つときに読めずに外した物）。{"ok", "plugins"}  … 要合言葉
//	POST /api/plugins/disable {"id"} 入れた追加プラグインを無効に戻す（アノテーションと UI マッピングの差分は残す）。{"ok", "changed"}（もう無効なら changed が偽）か {"ok": false, "reason"}  … 要合言葉
//	POST /api/settings/reset-ui-mapping 利用者の設定の UI マッピングの差分を消す。{"ok", "changed"}（もう既定なら changed が偽）  … 要合言葉
//	GET  /api/events      SSE。状態の変わり目の知らせ（hub.go）                                    … 画面から
//	POST /api/perform     {"actions": [{"action", "args", "on", "lang", "ids", "now"}], "client", "seq", "key"} アクションバルクを行い（全部通るか全部断る。actions が空なら 400）、
//	                      {"ok", "reason", "permission", "detail", "result", "notice"}（ok 以外は無ければ省く。result は最後のアクションの結果）を返す。読めないページで断ったら code に理由の warning の番号。
//	                      変わったものは /api/events で知らせる                                     … 画面から
//	POST /api/perform-bulks {"client", "bulks": [{"actions", "seq", "key"}]} 窓が離れるときに、まだ送り届けていないアクションバルクをまとめて送る。並びの順に 1 つずつ行い、
//	                      断られた物があっても続きを行う。{} を返す（bulks か、どれかの actions が空なら、どれも行わず 400）  … 画面から
//	POST /api/warnings     {"client", "warnings": [{"code", "plugin", "params"}]} 窓が見つけた warning（その窓の分を入れ替える）。常駐が集めてログと、MCP 公開ツールの actions が返す物に出す  … 画面から
//	POST /api/log         {"client", "lines": [{"at", "text"}]} 窓が書き残した事（つながりが切れた・読み直せなかったなど。at は窓の時刻）。常駐のログに出す  … 画面から
//	GET  /api/developer-log?epoch=&after=  実行ログ {"on", "epoch", "calls", "warnings"}（calls は番号 after より後の物。epoch が今と違えば全部。developer_log.go）  … 画面から
//	POST /api/developer-log/clear  {} 実行ログの呼び出しを全部消す                    … 画面から
//	POST /api/ai-edit-tickets  {"act", "places", "outcome", "entry", "lost"} 窓が、AI の変更のうちページとフォルダ places を見た（seen）・見られる前に消えた（lost。ステージエントリ entry の、消えた所と AI の値）（ai_edit_tickets.go）  … 画面から
//	POST /api/screen-plugins/disable {"plugins": [{"id", "reason"}]} 利用者の窓が組み込めなかった追加プラグインを、並びの順に無効に戻す（アノテーションは残す。
//	                      窓が開く前に行い、断られたら起動エラーの画面のボタンで）。理由 reason は、常駐が自分で組めなかった物と同じく W037 に残す。
//	                      もう足していない id は飛ばす（ほかの窓や AI が先に外していても、組まれない状態になれば成功）。
//	                      {"ok"} か、無効にできなかった所で止めて {"ok": false, "id", "reason"}（それより前の物は無効のまま）  … 画面から
//	POST /api/screen-plugins/uninstall {"id"} 入れた追加プラグインを、設定画面からアンインストールする（POST /api/plugins/uninstall と同じ）。{"ok"} か {"ok": false, "reason"}  … 画面から
//	POST /api/screen-plugins/if-uninstalled {"id"} 入れた追加プラグイン id をアンインストールしたら読めない物のフォルダへ移る物と止まる物（if-off と同じ形）と、消えるアノテーションの数 annotations（書かない）。
//	                      {"ok", "moved", "stops", "annotations"} か、読めない物のフォルダの行が形に合わなければ {"ok": false, "reason": "broken", "stops", "annotations"}  … 画面から
//	POST /api/screen-plugins/stage-source {"text"} か {"source"} インストール元（text は入力Formに打った物: このマシンの場所〈WSL の常駐なら Windows の形も〉・npm の名前・URL。
//	                      source は plugin.Source）を、インストールする前に読む（plugin_stage.go）。
//	                      {"ok", "plugin": {"staged", "id", "title", "version", "description", "installed", "change", "origin", "installedOrigin", "sameOrigin", "unmet", "moved", "stops", "broken"}}
//	                      か {"ok": false, "reason": "not-found" | "refused"}（断った理由はログに）  … 画面から
//	POST /api/screen-plugins/stage-zip 本文は開発者プロジェクトを包んだ zip（application/octet-stream、50MB まで）。stage-source と同じ答え（大きすぎれば reason "too-large"）  … 画面から
//	POST /api/screen-plugins/install {"staged", "id"} 読んだ入れる元 staged を、名乗る id が id のときだけインストールする。{"ok"} か {"ok": false, "reason"}  … 画面から
//	POST /api/screen-plugins/unstage {"staged"} 読んだ入れる元 staged を捨てる。{"ok"}  … 画面から
//	POST /api/update/check   新しい版を今確かめ、結果（UpdateStatus）を返す（全部の窓にも update-status で知らせる）。聞けなければ 502 で、前の結果は変えない  … 画面から
//	POST /api/update/run     版を上げ始める（様子は update-status で知らせる）。{"ok": true} か、上げられない・もう上げているなら {"ok": false}  … 画面から
//	GET  /api/archive?subject=<種類>&id=<レコードの id>  アーカイブを書き出す。進み具合と結果の行に続けて、成功したときだけ zip を返す
//	POST /api/archive/preview  本文の zip を取り込むときの変更を調べる。名前などの変更はクエリ edits に JSON で渡す
//	POST /api/archive/import   本文の zip を取り込む（edits は preview と同じ。置き換えるときは replace=1、中止のための印は import）
//	POST /api/archive/cancel   {"import"} その印の取り込みの中止を頼み、{"stopped"} を返す
//	POST /api/carry-files      {"entry"} 郵便に添付するファイルをまとめ、成功すれば {"ok": true, "attachment"} を返す
//	GET  /api/permission-asks/{id}      許可の答えを待つ呼び出しを返す
//	POST /api/permission-asks/answer    {"id", "decision", "message"} 許可の問いに答える（message は断る理由を書いたときだけ）
//	GET  /api/tool-denials/{id}         断られた呼び出し call と理由 why を返す
//	POST /api/tool-denials/dismiss      {"id"} 断りの印を消す
//	GET  /api/backup         バックアップの置き場と一覧（BackupList）  … 画面から
//	POST /api/backup/take    今すぐの分を取り、古い物を消して、一覧（BackupList）を返す  … 画面から
//	POST /api/backup/settings {"daily"?, "keep"?, "dir"?} バックアップの設定の、送られた項目だけを変える（dir の空は既定の置き場）。{"ok": true, "backups": 一覧（BackupList）} か、置き場に書けなければ {"ok": false, "reason": "not-writable"}  … 画面から
//	POST /api/backup/restore {name} 一覧の中のその名前のバックアップにリストアし始める（常駐は止まって立て直る）。{"ok": true} か {"ok": false, "reason": "unknown" | "newer"}  … 画面から
//	POST /api/backup/restore-failed  matomezu restore が入れ替えられずに常駐を立て直した（一覧の restoreFailed が立つ）  … 要合言葉
//	GET  /api/update/log     最後に版を上げたときの出力 {"log"}  … 画面から
//	POST /api/update/failed  画面から始めた matomezu update が、できなかった事を残して終わった  … 要合言葉
//	POST /api/update/done    matomezu update が全部できて終わった  … 要合言葉
//	POST /api/update/hooks   {"program", "space", "stopped"} AI のプログラムが、更新した matomezu のフックを承認されるまで止めているか（aiwire.HooksState。update-status で知らせる）  … 要合言葉
//	POST /api/unreadable/purge {"id"} 読めない物のフォルダの直下の物 id を、中の物の行ごと完全に消す（アクションでなく、窓の履歴に入らない）。
//	                      {"ok"} か、直下に無ければ {"ok": false, "reason": "not-inside"}（何も書かない）  … 画面から
//	POST /api/unreadable/if-off {"ids"} 追加プラグイン ids を無効にしたら読めない物のフォルダへ移る物と、依存先が足りなくなって止まる、今動いている追加プラグイン（書かない）。
//	                      {"ok", "moved": [{"id", "kind", "holder", "code", "type"}], "stops": [id]} か、読めない物のフォルダの行が形に合わなければ {"ok": false, "reason": "broken", "stops"}  … 画面から
//	POST /api/view        {"client", "view", "editLocks", "recordLocks", "recordNoteLocks", "bookNoteLocks", "tending", "opened", "focused", "seq", "lang"} 窓のカレントのステージが見ているもの（view）と、利用者が直している物（editLocks。
//	                      ブックの id → 物の id の並び。AI のアクションがそれを変えるか消すなら断る。editlock.go）と、その窓がフォーカスされたか。
//	                      seq は窓ごとに増やす番号で、受けたものより古い番号の view と editLocks は捨てる（届く順が入れ替わるため）。lang は窓の今の言語（window.go の UserLang）  … 画面から
//	POST /api/hold        {"client", "entries", "records": [{"subject", "id"}]} 窓が中身を持つステージエントリ（ブックと、ブックの外のページ・バインダの id。hold.go）とレコード（record_hold.go）。{"pages": [{"id", "page", "version"}], "records": [{"subject", "id", "record", "version"}]}（その中の全部のページと、在るレコード。中身ごと。entries を省けば、ステージエントリの名乗りは変えず、pages も無い）か、
//	                      知らない窓なら 404。名乗った後の changed は、その中のページとレコードだけを中身ごと、ほかのページをページメタだけ、ほかのレコードを後読みフィールドを抜いた行にする  … 画面から
//	POST /api/asset-pages {"asset"} アセット asset を指すページ（ゴミ箱・読めない物のフォルダ・バックヤードの中も。hold.go）。{"pages": [ページの id]}（中身は、窓が名乗って取る）。
//	                      落としたファイルと同じアセットを指すページを、窓の持つ表でなく書庫の全部から引く。答えられなければ 500  … 画面から
//	GET  /api/search      横断検索（search.go。頼みは GET /api/ai/search と同じ形。aiBrief の無い種類も探し、当たりに label を添え、載せない物を既定で含める）  … 画面から
//	POST /api/assets      本文が画像のバイト列。アセットの置き場に入れ、{"ok", "asset", "mime", "width", "height"} か {"ok": false, "reason"}（assets.go）  … 画面から
//	GET  /api/assets/{id} アセットの中身（ずっと使い回させる。assets.go）  … 画面から
//	POST /api/page-users  {"ids"} ページ ids のそれぞれを使っている見える所のページ {"users": {id: [ページの id]}, "sure"}（書かない。core/page-users.ts）  … 画面から
//	POST /api/message/approve・/api/message/cancel {"id"} ほかのホストから届いた承認待ちの AI 間メッセージを承認する・キャンセルする。{"ok"} か {"ok": false, "reason": "not-pending"}（pending_message.go）  … 画面から
//	POST /api/screen/port     LAN の画面の入口のポートを取り直す（lan_screen.go の RepickScreenPort）。{"ok": true} か 409  … 画面から
//	POST /api/hosts/port      ホストどうしの入口のポートを取り直す（hosts_port.go の RepickHostPort）。{"ok": true} か 409  … 画面から
//	POST /api/hosts/wsl-proxy WSLプロキシを立て直す（hosts_wslproxy.go の RestartWSLProxy）。{"ok": true} か 409  … 画面から
//	POST /api/hosts/firewall  {"allow"} Windows のファイアウォールで入口のポートを許可する・取り消す（hosts_firewall.go の SetFirewall）。{"ok": true} か 409  … 画面から
//	POST /api/hosts/held/drop {"host", "id"} ほかのホストへの未配達のメッセージ（ホスト接続待ち）を捨てる（held_message.go の DropHeldMessage）。{"ok": true}  … 画面から
//	POST /api/hosts/pair      {"addr", "manual"} addr（番地:ポート）のホストにペアリングを頼み始める。様子は host-peers で知らせる。{"ok": true} か 409  … 画面から
//	POST /api/hosts/pair/end  頼んでいるペアリングをやめる。{"ok": true}  … 画面から
//	POST /api/hosts/check     ペアリングしたホストとつながっているかを確かめ始める（ファイアウォールの規則も読み直す）。{"ok": true}  … 画面から
//	POST /api/hosts/discover  mDNS で今すぐほかのホストを問う。{"ok": true}  … 画面から
//
// エンドポイント(MCP)（internal/mcp）は合言葉で通す:
//
//	GET  /api/ai/view        最後にフォーカスされた窓が見ているもの（{"current", "entry", "page", "selection", "awaiting"}。entry は開いているステージエントリ {"kind", "id"}（ブックか、ブックの外のページ・バインダ。何も開いていなければ無い）。無ければ null。awaiting は見ているステージエントリの、AI の応えを待つアノテーション。
//	                      ステージを並べないスクリーン（コントロールセンターなど）がカレントスクリーンの窓は {"current": "plain-screen", "hidden": {後ろに隠れているブックスクリーンの entry, page, selection, awaiting など}}）。
//	                      見えているスクリーンが見せるレコード（チケットスクリーンのチケットなど）があれば "records": [{"kind", "id", "current"}]（窓が送ったまま通す）
//	GET  /api/ai/books  {"books": [{"id", "title", "version", "warning", "awaiting"}]}（warning は機能台帳に無い物の W007 の 1 行、awaiting は AI の応えを待つアノテーションの数）
//	GET  /api/ai/books/{id}  {"id", "book", "version", "annotations", "bookAnnotations"（ブックそのものの物）, "placed"}（計算を打ち切ったら placed の代わりに "timedOut": {"seconds"}。?outline=1 ならページの目次。ai_outline.go）
//	GET  /api/ai/pages/{page}  {"entry", "folder", "page", "version", "annotations"} と、答えるなら placed・truncated・brokenWords・overlaps・colors か、その計算を打ち切ったら "timedOut": {"seconds"}（ページそのものかアノテーションの計算を打ち切ったら、/api/ai/view・books・folder・awaiting と同じく 504 の timed-out で断る。entry はそのページのステージエントリ {"kind", "id"}（そのページを持っているブックか、ブックの外のページならそのページ、ブックの外のバインダの中ならそのバインダ）、folder はそのページが入っているフォルダ（ブックの直下ならブック、バインダの中ならバインダ、ブックの外のページなら書庫のフォルダ）の id、version はそのページの版、annotations はそのページの物に立つもの。?outline=1 でページの中の物の目次、?item=id でその物だけ。ai_outline.go）
//	GET  /api/ai/binders/{binder}/background  バインダのバインダ背景のページを /api/ai/pages/{page} と同じ形で（folder はそのバインダ、annotations は空、truncated に fixes は無い。MCP 公開ツール read_background の binder。ai_annotations.go）
//	GET  /api/ai/pages/{page}/background  ページの背景（背景を持つタイプのページの、背景の形だけ）を /api/ai/pages/{page} と同じ形で（annotations は背景の形に付いた物。MCP 公開ツール read_background の page。ai_page.go）
//	GET  /api/ai/pages/{page}/image  画像のページの画像を AI に渡す形で {"ok", "reason", "mime", "width", "height", "sentWidth", "sentHeight", "data" か "svg"}（MCP 公開ツール read_image。ai_image.go）
//	GET  /api/ai/assets/{asset}/image  AI が読めるページかレコードが指すアセットの画像を、同じ形で（どれからも指されなければ 404。MCP 公開ツール read_image。ai_image.go）
//	GET  /api/ai/search      横断検索（search.go。AI に見せる種類だけを探し、載せない物を既定で除く）
//	POST /api/ai/assets      本文が画像のバイト列。POST /api/assets と同じ（ワークルームに入った AI だけ。入っていなければ {"ok": false, "reason": "not-joined", "detail"}。MCP 公開ツール import_image。assets.go）
//	GET  /api/ai/folder[?folder=ID]  書庫ホーム（folder が無いとき）かフォルダかブックの外のバインダ 1 つの {"id", "kind", "title", "path", "lineup", "bookAnnotations"（ブックの外のバインダそのものの物）}（書庫ホームからの道筋と、直下のエントリを 1 段だけ。folder が my-workdesk なら呼んだ AI の作業机。ai_folder.go）
//	GET  /api/ai/records?kind=K[&id=ID | &ids=a&ids=b | &where.key=value&is.key=absent&limit=N&before=ID]  AI に見せる種類（対象の定義の aiBrief）のレコード（ai_records.go）。
//	                      id はその 1 件の全文、ids は何件かの全文、どちらも無ければ一覧（索引キーで探す種類は {"kind","records","total","older"}）
//	GET  /api/ai/awaiting[?session=S]    {"awaiting": [{"entry", "title", "annotation", "brief"}], "undone": [{"entry", "title", "at", "lost"}], "failed": [{"book", "title", "key", "changed"}], "removed": [{"book", "title", "key", "cause"}]}
//	                         AI の応えを待つアノテーションの全部と、見られる前に利用者が戻した AI の変更の全部と、失敗にした AI 編集チケット（変更提案郵便など）の全部と、
//	                         郵便が消えたと記した AI 編集チケット（cause は上限で消えた limit か、利用者が消した user）の全部
//	                         （undone と failed と removed は、渡したら、次の利用者トリガートークのときに消える）
//	GET  /api/ai/watch?host=<プロセス id>&session=<立てたときのセッション id>（どちらか一方は要る）[&hostSpace&maxLine&maxNotice&gap&breaks&ahead&sessions&refresh&clearIn&clearListed]  SSE。そのプロセス id かセッション id の AI を起こす知らせ（event: wake、data: {"line", "id", "session", "text"}。参加の要求が受け入れられた・断られた、AI 間メッセージ。sessions=1 なら参加中の会話のセッション id 一覧も event: sessions で流す。refresh で受け取れる方式を伝えると event: refresh でリフレッシュの頼みも流す。watch.go）
//	POST /api/ai/refresh-ready {"sessionId"} ターンの終わりに、watch 側でリフレッシュを実行してよいと伝える
//	POST /api/ai/watch/refresh-ack {"session", "mode", "result"} watch 側でリフレッシュできなかった結果（failed・shortened・overtaken）を返す
//	POST /api/ai/refresh-due {"sessionId"} そのセッションが受けたリフレッシュリクエスト {"mode", "text"}（mode は clear か compact。text は会話のクリアのあとの会話に打つ文。無ければどちらも空。済むまで残す。AI のプログラムの部品がターンの終わりに訊く。refresh.go）
//	POST /api/ai/compacted   {"sessionId", "joinedMax"} そのセッションの会話がコンパクトされた（AI のプログラムの部品が知らせる）。頼んだ会話のコンパクトを済んだと見て、会話に渡し直す参加を伝える文 {"text"} を返す（compacted.go）
//	POST /api/ai/handoff-due {"sessionId"} そのセッションの AI がターンを終える前にする事 {"text"}（会話を空にできると名乗った AI には、前の作業の事とノートを書いて会話を空にする頼みか、会話を空にできなかった知らせ。どの AI にも、作業中で利用者を待っていなければ作業ごとに 1 度、今の作業を続けるよう促す文。無ければ空。ターンの終わりのフックが訊いて止める。refresh.go）
//	POST /api/ai/replied-notices {"sessionId"} そのセッションの参加者の呼び出しの結果に載せた知らせのうち、AI に渡ったかを確かめていない物 {"since", "notices": [{"id", "text"}]}（ターンの終わりのフックが訊く。replied.go）
//	POST /api/ai/replied-notices/heard {"sessionId", "heard", "unheard"} 確かめた答え（知らせの id。渡っていない物は流し直す）。{} を返す
//	POST /api/ai/work-title {"sessionId"} そのセッションの作業名 {"workTitle"}（読むだけ。ターンの終わりのフックが読む。書かないなら空。talk_session.go の WorkTitle）
//	POST /api/ai/watch/ack   {"line", "id", "result"} 起こす知らせの通り道に流した知らせを渡せたか（delivered・woken・absent・held・failed）。{} を返す（watch.go）
//	POST /api/ai/reload-due  {"sessionId"} そのセッションの AI ごとの部品が今自分で読み直すか {"reload"}（AI のプログラムの部品がターンの終わりに訊く。client_update.go）
//	POST /api/ai/open-choice {"sessionId", "press", "done", "tools"} AI のプログラムの画面に部品が出す、matomezu を開くボタンの様子 {"show", "usualOpen", "busy", "words"}（press・done は、ボタンの仕事の始めと終わり。tools は、その間に部品が使った内蔵ブラウザのツールの数。words は、利用者の言語がまだ分からなければ空。matomezu に参加していない会話の部品も訊く。open_choice.go）
//	POST /api/ai/watch-due   {"sessionId", "talked"} そのセッションに起こす知らせの通り道が無い事を、AI に今伝えるか {"due", "reaches"}（AI が自分で watch を動かす AI のプログラムのフックが訊く。watch_due.go）
//	POST /api/ai/talked      {"sessionId", "host", "hostSpace", "candidates", "woken", "prompt", "refreshModes", "refreshable", "pendingUpdate", "installed", "hooks"} AI のターンが始まった（AI のフックが知らせる）。candidates が無く woken でなければ、利用者トリガートークのときに行うアクションを、アノテーションのあるブックごとに行い、AI に渡した、見られる前に消えた AI の変更を消す。 refreshModes は、AI ごとの部品ができるリフレッシュリクエストのやり方（無く refreshable なら会話のクリアだけ。refreshable は古い部品の名乗り）。
//	                         woken は、利用者トリガートークでなく、裏の知らせ（watch の 1 行など）で始まったターンのフック（結びつけと「参加しました」の知らせだけを行う）。prompt（ターンの入力）が起こす知らせの通り道に貸した知らせの文（幾つかを改行でつないだ物も。WokenBy）でも同じ。
//	                         どちらも {"welcomes", "unbound", "workTitle"} を返す（セッションと参加者の結びつけと「参加しました」の知らせと、作業名。talk_session.go）。prompt が貸した知らせの文（幾つかを改行でつないだ物も。WokenBy）なら、利用者の言葉でないと AI に伝える文の forAi も返す
//	POST /api/ai/model       {"sessionId", "model", "host", "hostSpace"} AI のフックがセッションのモデルを知らせる（model.go）。{} を返す
//	POST /api/ai/offscreen     {"host", "hostSpace", "sessions"} AI の側の部品が、利用者と話している所に出ていないセッションの集まりを伝える（offscreen.go）。{} を返す
//	POST /api/ai/clearable     {"host", "hostSpace", "sessions"} AI の側の部品が、今会話のクリアができるセッションの集まりを伝える（clearable.go）。{} を返す
//	POST /api/ai/refused       {"tool", "text"} MCP の中で断って常駐に届かなかった呼び出しを知らせる（recorded_calls.go）。{} を返す
//	POST /api/ai/opened        {"host", "hostSpace", "sessions", "endWithHost"} AI の側の部品が、AI のプログラムが今開いている会話を伝える（opened.go）。{} を返す
//	POST /api/ai/context-use {"sessionId", "host", "hostSpace", "contextUse", "event", "tool"} AI のフックがセッションの今のコンテキストの量と上限（{"used", "aiScale"}、読めなければ "unknown"）と、
//	ツールを使い終えた・ターンが終わった・利用者にツールの許可を求めた事（event）とそのツールの鍵（tool）を知らせる（context_use.go）。{} を返す
//	POST /api/ai/tool-denied {"sessionId", "id", "call", "reason"} AI のプログラムの自動の判定がツールの呼び出しを断った事を、フックが知らせる（tool_denial.go）。{} を返す
//	POST /api/ai/permission-wait {"sessionId", "tool", "call"} 許可の問いに利用者が窓で答えるまで待ち、{"decision", "message"}（窓で答えなければ空）を返す（permission_ask.go）
//	POST /api/ai/subagent-call {"toolUse", "subagent"} そのツールの呼び出しがサブエージェントの物だと、フックが知らせる（subagent_calls.go）。{} を返す
//	POST /api/ai/pane        内蔵ブラウザのツールの始まりと終わり、ターンの終わりなどを知らせる（aiwire.PaneCall。pane.go）
//	POST /api/ai/panel       会話の横の画面のための、MCP のプロセスだけの口（aiwire.PanelCall。app_panel_http.go）
//	POST /api/ai/worktree-edit {"sessionId", "host", "hostSpace", "at", "edit"} AI の側の部品が、編集の前か編集のすぐあとに、編集先の worktree の値（edit）と、
//	                         AI のプログラムが動くディレクトリの値（at。読めなければ無い）を知らせる（worktree.go）。{"notice"} を返す（編集した AI に渡す文。無ければ省く）
//	GET  /api/ai/settings    AI が読む利用者の設定（項目の id → 値。engine.AISettings）
//	GET  /api/ai/catalog?ids=a&ids=b  MCP 公開ツールの actions が返す物。ids が無ければ {"version", "index", "warnings"}（一覧の版と目次。warnings は今あるときだけ）、あれば ids の物の全文 {"version", 表の名前: [全文]..., "unknown"}
//	POST /api/ai/perform     {"action", "args", "on"} か {"actions": [{"action", "args", "on", "fill"}]}（順に行い、全部通るか全部断る。aiwire.BulkMax まで）と、待つ秒数 "timeoutSec"。
//	                         アクションを利用者の言語で行い、{"ok", "reason", "permission", "detail", "result", "notice"}（ok 以外は無ければ省く）を返す。actions のときは、アクションごとの結果 "results" と断られたアクションの番号 "at" も添える
//	GET  /api/ai/join-rules  参加を頼む AI が読む手順。
//	POST /api/ai/join        {"ai", "model", "env", "sessionName", "link", "sessionId", "workroom", "adeWorkspace", "aiUi", "repository"} 参加を頼む（参加者を作り、利用者に知らせる郵便を送る）。{"ok", "participant"} か弾いた理由（join.go）
//	POST /api/ai/message     {"to", "host", "text"} AI 間メッセージを、ワークルーム to の参加者に送る（host はペアリングしたホストのホストエイリアス。受け取られるまで送り先の常駐が持つ）。{"ok", "queued"} か断った理由（message.go）
//	GET  /api/ai/workrooms?host=  送れるワークルームの一覧。host が無ければ、このホストの一覧とペアリングしたホストのホストエイリアス、あればそのホストの写し（ai_workrooms.go の aiWorkrooms）
//	POST /api/ai/show        {"book", "page", "binder", "stage", "split", "mode"} 最後にフォーカスされた窓にブックを出す（Hub.Show）。
//	                         窓が無ければブラウザで開き、つながるのを待ってから出す。{"ok", "opened"} か {"ok": false, "reason", "url"} を返す
//
// 合言葉は Authorization: Bearer <token> で渡す（server.json の token。常駐ごとに作る）。
// 「画面から」の入口は、この常駐の画面からの頼みで、画面 cookie を持つブラウザの物だけを受ける（screen。sameOrigin でほかのサイトに開かれたページから書かせず、withCookie で cookie の鍵を確かめる。screen_cookie_http.go）。
// 画面 cookie は、ブラウザを開くときの URL の使い捨てのコードで渡す:
//
//	GET  /draw?code=…       裏窓の役のコードで cookie を受け取り、裏窓の画面を開く（draw.go）
//	GET  /api/draw/{shot}・/api/draw/{shot}/hold、POST /api/draw/{shot}/drawn は裏窓が使う（draw.go）
//	GET  /cookie?code=…  コードを 1 度だけ受け付け、鍵を cookie（HttpOnly）に置いて / へ戻す
//	POST /api/open     （合言葉つき）cookie のコード付きでブラウザを開く。コードは返さない（matomezu open）
//	POST /api/pane/open 同じ事を、内蔵ブラウザの窓から頼む（pane.go）
//	GET  /pane?mark=…       内蔵ブラウザの窓の画面。印が合えば、内蔵ブラウザの役の画面 cookie と渡し状を付ける（pane.go）
//	POST /api/pane/key      {"grant"} 渡し状と引き換えに、窓が作ったタブの鍵（ヘッダ）を受ける。{"ok"}（pane.go）
//	POST /api/pane/listen   {"client"} その窓へ、タブの鍵の様子を /api/events の pane で知らせ始める。{"ok": true}（pane.go）
//
// 画面 cookie の無いブラウザ（LAN のほかのマシンなど）には、cookie を持つ画面が出す画面コードを打たせて渡す（screen_cookie.go）:
//
//	POST /cookie/code             {"code"} 画面コードを受け付けたら鍵を cookie に置いて {"ok": true}、違えば {"ok": false}（LAN の画面の入口でも通す）
//	POST /api/screen/code         画面コードを出す {"code", "expiry"}  … 画面から
//	GET  /api/screen/browsers     画面 cookie を持つブラウザの一覧 {"browsers"}  … 画面から
//	POST /api/screen/browsers/revoke {"id"} そのブラウザの鍵を取り消す。{"ok"}（取り消したか）  … 画面から
//
// ほかに、開発用とテスト用のビルドでだけ足す口がある（rejoin_pass.go・books_for_test_e2e.go）。
package server

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// user は設定の持ち主（利用者は 1 人）
const user = "me"

// 書く頼みの中身の大きさの上限
const maxBody = 16 << 20

// Options は常駐の中身
type Options struct {
	Web     fs.FS  // 配る画面のファイル（index.html が根）
	Token   string // 合言葉
	Version string
	Stop    func() // /api/stop で呼ぶ。呼ばれたら常駐を止める
	Hub     *Hub
	URL     string                 // 画面の URL
	Open    func(url string) error // url をブラウザで開く（無ければ開かない）。cookie のコードを付けた url を渡す
	Cookies *ScreenCookies         // 画面 cookie（無ければ、保存しない物を作る）
	Panes   *PaneTabs              // 内蔵ブラウザのタブの鍵（無ければ作る）
	// SameOSUser は、client から server へつないできたのが常駐と同じ OS 利用者のプログラムかを確かめ、違うか確かめられなければ誤りを返す（SameOSUser の返す物。無ければ、画面 cookie の鍵を渡す口は断る）
	SameOSUser func(ctx context.Context, client, server netip.AddrPort) error
	// Shoot は、見えない形で起こしたブラウザに url を width×height の窓で描かせて撮った PNG を返す（無ければページを描けない）。
	// 見えない形で起こせるブラウザが無ければ ErrNoBrowser を包んで返す
	Shoot    func(ctx context.Context, url string, width, height int) ([]byte, error)
	Drawings *Drawings     // 描いている物（無ければ作る）
	Wait     time.Duration // ブラウザで開いた窓がつながるのを待つ長さ（0 なら windowWait）
	Latest   time.Duration // 最後にフォーカスされた窓が見ているものを知らせるのを待つ上限（0 なら latestWait）
	Keep     time.Duration // 窓に keep を送る間隔（0 なら keepAlive）
}

// windowWait は、ブラウザで開いた窓がつながるのを待つ既定の長さ
const windowWait = 20 * time.Second

// latestWait は、最後にフォーカスされた窓が見ているものを知らせるのを待つ既定の上限（ふつうは数十ミリ秒で届く。窓が固まったときのため）
const latestWait = 3 * time.Second

// waitLatest は、AI に答える前に、最後にフォーカスされた窓が見ているものを知らせるのを待つ（開いた直後の窓を飛ばして、前の窓を選ばないため）
func (o Options) waitLatest() {
	d := o.Latest
	if d == 0 {
		d = latestWait
	}
	o.Hub.WaitLatest(d)
}

// つながりを保ち、窓につながっていると見せるために keep を送る間隔
const keepAlive = 25 * time.Second

// Handler は常駐の入口をまとめた http.Handler
func Handler(o Options) http.Handler {
	if o.Cookies == nil {
		o.Cookies = NewScreenCookies(nil, nil)
	}
	if o.Drawings == nil {
		o.Drawings = NewDrawings()
	}
	if o.Panes == nil {
		o.Panes = NewPaneTabs()
	}
	if o.Hub != nil && o.URL != "" {
		o.Hub.screenURL.Store(&o.URL)
	}
	mux := &lanRoutes{mux: http.NewServeMux(), lan: map[string]bool{}}
	mux.Handle("GET /api/ping", o.auth(func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{"version": o.Version, "pid": os.Getpid()})
	}))
	mux.Handle("POST /api/stop", o.auth(func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{})
		if o.Stop != nil {
			go o.Stop()
		}
	}))
	mux.Handle("GET /api/data", o.screenForDrawing(o.data))
	mux.Handle("GET /api/search", o.screenForVisitors(o.search(true)))
	mux.Handle("GET /api/events", o.screenForVisitors(o.events))
	mux.Handle("GET /api/plugins/{id}/{file}", o.screenForDrawing(o.pluginFile))
	mux.Handle("GET /api/plugins/{id}/files/{path...}", o.screenForDrawing(o.pluginFolderFile))
	mux.Handle("GET /cookie", o.fromSameOSUser(o.giveCookie))
	mux.Handle("GET /draw", o.fromSameOSUser(o.giveDrawCookie))
	mux.Handle("GET /pane", o.fromSameOSUser(o.enterPane))
	mux.Handle("POST /api/pane/key", o.paneOnly(o.paneKeyAPI))
	mux.Handle("POST /api/pane/listen", o.paneOnly(o.paneListenAPI))
	mux.Handle("POST /api/pane/open", o.paneOnly(o.openAPI))
	mux.Handle("GET /api/draw/{shot}", o.drawOnly(o.drawSpecAPI))
	mux.Handle("GET /api/draw/{shot}/hold", o.drawOnly(o.drawHold))
	mux.Handle("POST /api/draw/{shot}/drawn", o.drawOnly(o.drawDone))
	mux.HandleLAN("POST /cookie/code", sameOrigin(o.giveCookieByBrowserCode))
	mux.Handle("POST /api/screen/code", o.screen(o.browserCodeAPI))
	mux.Handle("GET /api/screen/browsers", o.screen(o.browsersAPI))
	mux.Handle("POST /api/screen/browsers/revoke", o.screen(o.revokeBrowserAPI))
	mux.Handle("POST /api/open", o.auth(o.openAPI))
	mux.Handle("POST /api/plugins/install", o.auth(o.installPlugin))
	mux.Handle("POST /api/plugins/uninstall", o.auth(o.uninstallPlugin))
	mux.Handle("GET /api/plugins", o.auth(o.listPlugins))
	mux.Handle("POST /api/plugins/disable", o.auth(o.disablePlugin))
	mux.Handle("POST /api/settings/reset-ui-mapping", o.auth(o.resetUiMapping))
	mux.Handle("POST /api/perform", o.screen(o.perform))
	mux.Handle("POST /api/perform-bulks", o.screen(o.performBulks))
	mux.Handle("POST /api/assets", o.screen(o.importAsset, octetStream))
	mux.Handle("POST /api/carry-files", o.screen(o.packCarryFile))
	mux.Handle("GET /api/assets/{id}", o.screenForDrawing(o.serveAsset))
	mux.Handle("POST /api/view", o.screenByWindow(o.view))
	mux.Handle("POST /api/hold", o.screenForVisitors(o.hold))
	mux.Handle("POST /api/asset-pages", o.screenByWindow(o.assetPages))
	mux.Handle("POST /api/warnings", o.screenByWindow(o.warnings))
	mux.Handle("POST /api/log", o.screenByWindow(o.windowLog))
	mux.Handle("GET /api/developer-log", o.screenNotInPane(o.readDeveloperLog))
	mux.Handle("POST /api/developer-log/clear", o.screen(o.clearDeveloperLog))
	mux.Handle("POST /api/ai-edit-tickets", o.screenByWindow(o.aiEditTicket))
	mux.Handle("POST /api/screen-plugins/disable", o.screen(o.disablePluginsFromScreen))
	mux.Handle("POST /api/screen-plugins/uninstall", o.screen(o.uninstallPlugin))
	mux.Handle("POST /api/screen-plugins/if-uninstalled", o.screenByWindow(o.ifUninstalled))
	mux.Handle("POST /api/screen-plugins/stage-source", o.screen(o.stageSource))
	mux.Handle("POST /api/screen-plugins/stage-zip", o.screen(o.stageZip, octetStream))
	mux.Handle("POST /api/screen-plugins/install", o.screen(o.installStaged))
	mux.Handle("POST /api/screen-plugins/unstage", o.screen(o.unstage))
	mux.Handle("POST /api/unreadable/purge", o.screen(o.purgeUnreadable))
	mux.Handle("POST /api/update/check", o.screen(o.checkUpdate))
	o.backupRoutes(mux)
	mux.Handle("GET /api/archive", o.screen(o.exportArchive))
	mux.Handle("POST /api/archive/preview", o.screen(o.previewArchiveRequest, octetStream))
	mux.Handle("POST /api/archive/import", o.screen(o.importArchiveRequest, octetStream))
	mux.Handle("POST /api/archive/cancel", o.screen(o.cancelArchiveRequest))
	mux.Handle("POST /api/screen/port", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		if err := o.Hub.RepickScreenPort(); err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/port", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		if err := o.Hub.RepickHostPort(); err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/wsl-proxy", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		if err := o.Hub.RestartWSLProxy(); err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/held/drop", o.screen(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Host string `json:"host"`
			ID   string `json:"id"`
		}
		if !readJSON(w, r, &body) {
			return
		}
		o.Hub.DropHeldMessage(body.Host, body.ID)
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/firewall", o.screen(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Allow bool `json:"allow"`
		}
		if !readJSON(w, r, &body) {
			return
		}
		if err := o.Hub.SetFirewall(body.Allow); err != nil {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/pair", o.screen(o.startPairing))
	mux.Handle("POST /api/hosts/pair/end", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		o.Hub.EndPairing()
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/check", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		o.Hub.CheckPeers()
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/hosts/discover", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		o.Hub.Discover()
		writeJSON(w, map[string]bool{"ok": true})
	}))
	mux.Handle("POST /api/update/run", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]bool{"ok": o.Hub.RunUpdate()})
	}))
	mux.Handle("GET /api/update/log", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		log, err := o.Hub.UpdateLog()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]string{"log": log})
	}))
	mux.Handle("POST /api/update/failed", o.auth(func(w http.ResponseWriter, _ *http.Request) {
		o.Hub.NoteUpdateEnded(true)
		writeJSON(w, map[string]any{})
	}))
	mux.Handle("POST /api/update/done", o.auth(func(w http.ResponseWriter, _ *http.Request) {
		o.Hub.NoteUpdateEnded(false)
		writeJSON(w, map[string]any{})
	}))
	mux.Handle("POST /"+aiwire.UpdateHooksPath, o.auth(func(w http.ResponseWriter, r *http.Request) {
		var state aiwire.HooksState
		if !readJSON(w, r, &state) {
			return
		}
		o.Hub.NoteHooks(state)
		writeJSON(w, map[string]any{})
	}))
	mux.Handle("POST /api/message/approve", o.screen(o.approveMessage))
	mux.Handle("POST /api/message/cancel", o.screen(o.cancelMessage))
	mux.Handle("GET /api/permission-asks/{id}", o.screenNotInPane(o.permissionAsk))
	mux.Handle("POST /api/permission-asks/answer", o.screenNotInPane(o.answerPermission))
	mux.Handle("GET /api/tool-denials/{id}", o.screenNotInPane(o.toolDenial))
	mux.Handle("POST /api/tool-denials/dismiss", o.screen(o.dismissToolDenial))
	mux.Handle("POST /api/unreadable/if-off", o.screenByWindow(o.movedIfOff))
	mux.Handle("POST /api/page-users", o.screenByWindow(o.pageUsers))
	mux.Handle("GET /api/ai/view", o.ai(o.aiView))
	mux.Handle("GET /api/ai/books", o.ai(o.aiBooks))
	mux.Handle("GET /api/ai/books/{id}", o.ai(o.aiBook))
	mux.Handle("GET /api/ai/pages/{page}", o.ai(o.aiPage))
	mux.Handle("GET /api/ai/pages/{page}/image", o.ai(o.aiPageImage))
	mux.Handle("GET /api/ai/binders/{binder}/background", o.ai(o.aiBinderBackground))
	mux.Handle("GET /api/ai/pages/{page}/background", o.ai(o.aiPageBackground))
	mux.Handle("GET /api/ai/assets/{asset}/image", o.ai(o.aiAssetImage))
	mux.Handle("GET /api/ai/folder", o.ai(o.aiFolder))
	mux.Handle("GET /"+aiwire.AwaitingPath, o.ai(o.aiAwaiting))
	mux.Handle("GET /"+aiwire.WatchPath, o.ai(o.aiWatch))
	mux.Handle("POST /"+aiwire.WatchAckPath, o.ai(o.aiWatchAck))
	mux.Handle("POST /"+aiwire.RefreshAckPath, o.ai(o.aiWatchRefreshAck))
	mux.Handle("GET /api/ai/records", o.ai(o.aiRecords))
	mux.Handle("GET /api/ai/search", o.ai(o.search(false)))
	mux.Handle("POST /"+aiwire.TalkedPath, o.ai(o.aiTalked))
	mux.Handle("POST /"+aiwire.WorkTitlePath, o.ai(o.aiWorkTitle))
	mux.Handle("POST /"+aiwire.RefreshDuePath, o.ai(o.aiRefreshDue))
	mux.Handle("POST /"+aiwire.RefreshReadyPath, o.ai(o.aiRefreshReady))
	mux.Handle("POST /"+aiwire.CompactedPath, o.ai(o.aiCompacted))
	mux.Handle("POST /"+aiwire.ReloadDuePath, o.ai(o.aiReloadDue))
	mux.Handle("POST /"+aiwire.OpenChoicePath, o.auth(o.aiOpenChoice))
	mux.Handle("POST /"+aiwire.WatchDuePath, o.ai(o.aiWatchDue))
	mux.Handle("POST /"+aiwire.HandoffDuePath, o.ai(o.aiHandoffDue))
	mux.Handle("POST /"+aiwire.RepliedNoticesPath, o.ai(o.aiRepliedNotices))
	mux.Handle("POST /"+aiwire.HeardRepliesPath, o.ai(o.aiHeardReplies))
	mux.Handle("POST /"+aiwire.ModelPath, o.ai(o.aiModel))
	mux.Handle("POST /"+aiwire.SubagentCallPath, o.auth(o.aiSubagentCall))
	mux.Handle("POST /"+aiwire.PanePath, o.auth(o.aiPane))
	mux.Handle("POST /"+aiwire.PanelPath, o.auth(o.fromSameOSUser(o.aiPanel).ServeHTTP))
	mux.Handle("POST /"+aiwire.OffscreenPath, o.ai(o.aiOffscreen))
	mux.Handle("POST /"+aiwire.ClearablePath, o.ai(o.aiClearable))
	mux.Handle("POST /"+aiwire.RefusedPath, o.ai(o.aiRefused))
	mux.Handle("POST /"+aiwire.OpenedPath, o.ai(o.aiOpened))
	mux.Handle("POST /"+aiwire.ContextUsePath, o.ai(o.aiContextUse))
	mux.Handle("POST /"+aiwire.ToolDeniedPath, o.ai(o.aiToolDenied))
	mux.Handle("POST /"+aiwire.PermissionWaitPath, o.ai(o.aiPermissionWait))
	mux.Handle("POST /"+aiwire.WorktreeEditPath, o.ai(o.aiWorktreeEdit))
	mux.Handle("POST /api/ai/assets", o.ai(o.importAIAsset))
	routesForTest(mux.mux, o)
	routesForDev(mux.mux, o)
	mux.Handle("GET /api/ai/settings", o.ai(func(w http.ResponseWriter, _ *http.Request) {
		settings, err := o.Hub.AISettings()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(settings)
	}))
	mux.Handle("GET /api/ai/catalog", o.ai(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(o.Hub.AICatalog(r.URL.Query()["ids"]))
	}))
	mux.Handle("POST /api/ai/perform", o.ai(o.aiPerform))
	mux.Handle("POST /api/ai/show", o.ai(o.aiShow))
	mux.Handle("GET /api/ai/join-rules", o.ai(o.aiJoinRules))
	mux.Handle("POST /api/ai/join", o.ai(o.aiJoin))
	mux.Handle("POST /api/ai/message", o.ai(o.aiMessage))
	mux.Handle("GET /api/ai/workrooms", o.ai(o.aiWorkrooms))
	mux.Handle("/api/", http.NotFoundHandler())
	mux.HandleLAN("/", o.webFiles())
	return mux
}

// auth は合言葉の合う頼みだけを通す
func (o Options) auth(h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || subtle.ConstantTimeCompare([]byte(got), []byte(o.Token)) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		h(w, r)
	})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

// sameOrigin は、この常駐の画面からの頼みだけを通す。宛先（Host）が手元の名前（LAN の画面の入口では、その入口の受ける名前で HTTPS）で、
// Origin があればその宛先と同じ（ほかのサイトのページからは Origin が違う）。書く頼みは JSON の本文に限る（ほかのサイトのフォームからは送れない）
func sameOrigin(h http.HandlerFunc) http.Handler { return sameOriginWith("application/json", h) }

// sameOriginWith は sameOrigin の、書く頼みの本文の種類を media に限る物（バイト列を受ける口は application/octet-stream。これもほかのサイトのフォームからは送れない）
func sameOriginWith(media string, h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		ok := err == nil && (host == "localhost" || net.ParseIP(host) != nil && net.ParseIP(host).IsLoopback())
		scheme := "http://"
		if l := lanScreenOf(r.Context()); l != nil {
			ok, scheme = r.TLS != nil && l.ownHost(r.Host), "https://"
		}
		origin := r.Header.Get("Origin")
		if !ok || (origin != "" && origin != scheme+r.Host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			if mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt != media {
				http.Error(w, "the body must be "+media, http.StatusUnsupportedMediaType)
				return
			}
		}
		h(w, r)
	})
}

// screenPlugin は、GET /api/data で利用者の窓に渡す追加プラグイン 1 つ（ビジターの窓に渡すのは visitorPlugin）
type screenPlugin struct {
	ID          string `json:"id"`
	Version     string `json:"version"`               // プラグインの版（matomezu.json の version）
	Title       string `json:"title"`                 // プラグインの名前（matomezu.json の title）
	Description string `json:"description,omitempty"` // プラグインの概要（matomezu.json の description）
	UI          string `json:"ui,omitempty"`          // 無効の物には無い（画面はコードを読まない）
	CSS         string `json:"css,omitempty"`
	// 無効の追加プラグイン（画面も、コードを動かさず id だけで組む）
	Disabled bool `json:"disabled,omitempty"`
	// インストール元（保管庫フォルダに入れた物で、記録のある物だけ）
	Origin *plugin.Origin `json:"origin,omitempty"`
}

func (o Options) data(w http.ResponseWriter, r *http.Request) {
	settings, annotations := o.Hub.Data()
	client := r.URL.Query().Get("client")
	if !o.ownClient(w, r, client) {
		return
	}
	pages, folders, unreadable := o.Hub.ScreenRows(client)
	if settings == nil {
		settings = json.RawMessage("null")
	}
	files, v := o.Hub.Plugins()
	plugins := make([]screenPlugin, len(files))
	for i, p := range files {
		plugins[i] = screenPlugin{ID: p.ID, Version: p.Version, Title: p.Title, Description: p.Description, Disabled: p.Disabled, Origin: p.Origin}
		if p.UI != nil {
			plugins[i].UI = fmt.Sprintf("api/plugins/%s/ui.js?v=%d", url.PathEscape(p.ID), v)
		}
		if p.CSS != nil {
			plugins[i].CSS = fmt.Sprintf("api/plugins/%s/ui.css?v=%d", url.PathEscape(p.ID), v)
		}
	}
	records, counters := o.Hub.Records(client)
	data := map[string]any{"pages": pages, "folders": folders, "settings": settings, "annotations": annotations, "records": records, "counters": counters, "plugins": plugins, "participantCalls": o.Hub.ParticipantCalls(), "participantReady": o.Hub.ParticipantReady(), "participantLive": o.Hub.ParticipantLive(), "recordedCalls": o.Hub.RecordedCalls(), "tendedRecords": o.Hub.TendedRecords(), "unreadableBooks": unreadable, "pluginProblems": o.Hub.PluginProblems(), "pluginClosures": o.Hub.PluginClosures()}
	// 起動したときの移し替えは、知らせにつないだ利用者の窓（client を添えた読み）にだけ渡す（ビジターの窓・裏窓や、つながる前の確かめの読みには渡さず、取っておく）
	if m := o.Hub.TakeStartMigrated(client); len(m) > 0 {
		data["migrated"] = m
	}
	data["recordAnnotations"] = o.Hub.RecordAnnotations()
	data["bookAnnotations"] = o.Hub.BookAnnotations()
	if u := o.Hub.UpdateStatus(); u.State != "" {
		data["update"] = u
	}
	if programs := o.Hub.AIPrograms(); len(programs) > 0 {
		data["aiPrograms"] = programs
	}
	if enabled, ok := o.Hub.EnabledPlugins(); ok {
		data["enabledPlugins"] = enabled
	}
	if bundled := o.Hub.BundledPlugins(files); len(bundled) > 0 {
		data["bundledPlugins"] = bundled
	}
	if s := o.Hub.HostStatus(); s.HostID != "" {
		data["host"] = s
		data["hostPeers"] = o.Hub.HostPeers()
	}
	if roleOf(r) == CookieRoleVisitor {
		data = o.Hub.VisitorData(data)
	}
	writeJSONInParts(w, data)
}

// checkUpdate は、画面の口: 新しい版を今確かめ、結果を返す。聞けなければ 502（前の結果は変えない）
func (o Options) checkUpdate(w http.ResponseWriter, r *http.Request) {
	s, err := o.Hub.CheckUpdate(r.Context())
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	writeJSON(w, s)
}

// startPairing は、画面の口: addr（番地:ポート）のホストにペアリングを頼み始める。manual は利用者が手で入れたか。様子は host-peers で知らせる
func (o Options) startPairing(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Addr   string `json:"addr"`
		Manual bool   `json:"manual"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	if req.Addr == "" {
		http.Error(w, "the body must be {\"addr\", \"manual\"}", http.StatusBadRequest)
		return
	}
	if err := o.Hub.StartPairing(req.Addr, req.Manual); err != nil {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// purgeUnreadable は、画面の口: 読めない物のフォルダの直下の物 id を完全に消す。直下に無ければ { ok: false, reason: "not-inside" }（何も書かない）
func (o Options) purgeUnreadable(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	if req.ID == "" {
		http.Error(w, "the body must be {\"id\"}", http.StatusBadRequest)
		return
	}
	done, err := o.Hub.PurgeUnreadable(req.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if !done {
		writeJSON(w, map[string]any{"ok": false, "reason": "not-inside"})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// pageUsers は、画面の口: ページ ids のそれぞれを使っている見える所のページ（{ users: { id: [ページの id] }, sure }。書かない）
func (o Options) pageUsers(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []string `json:"ids"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	if len(req.IDs) == 0 || slices.Contains(req.IDs, "") {
		http.Error(w, "the body must be {\"ids\"}", http.StatusBadRequest)
		return
	}
	users, err := o.Hub.PageUsers(req.IDs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if users.Users == nil {
		users.Users = map[string][]string{}
	}
	writeJSON(w, users)
}

// ownClient は、頼みが名指す窓の id client が、ほかのブラウザのつながりの物なら、知らない窓と同じに断って false（空と知らない id は通す）
func (o Options) ownClient(w http.ResponseWriter, r *http.Request, client string) bool {
	if client == "" || o.Hub.ownsClient(client, hashOf(cookieSecret(r))) {
		return true
	}
	http.Error(w, "unknown client", http.StatusNotFound)
	return false
}

func (o Options) perform(w http.ResponseWriter, r *http.Request) {
	var p Perform
	if !readJSON(w, r, &p) {
		return
	}
	if len(p.Actions) == 0 {
		http.Error(w, "actions must have at least one action", http.StatusBadRequest)
		return
	}
	if !o.ownClient(w, r, p.Client) {
		return
	}
	done, err := o.Hub.Perform(p)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, done)
}

// performBulks は、窓が離れるときにまとめて送ったアクションバルクを順に行う。断られた物の続きは行い（1 つずつ送るときと同じ）、
// 常駐の側の失敗ならそこで止める（その物は番号を覚えないので、続きを先に行うと、運んだ窓が送り直したときに順番が入れ替わる）
func (o Options) performBulks(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Client string    `json:"client"`
		Bulks  []Perform `json:"bulks"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	if len(req.Bulks) == 0 || slices.ContainsFunc(req.Bulks, func(p Perform) bool { return len(p.Actions) == 0 }) {
		http.Error(w, "bulks must have at least one bulk, each with at least one action", http.StatusBadRequest)
		return
	}
	if !o.ownClient(w, r, req.Client) {
		return
	}
	for _, p := range req.Bulks {
		p.Client = req.Client
		if _, err := o.Hub.Perform(p); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	writeJSON(w, map[string]any{})
}

func (o Options) view(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Client      string              `json:"client"`
		View        json.RawMessage     `json:"view"`
		Focused     bool                `json:"focused"`
		Seq         int64               `json:"seq"`         // 窓ごとに増やす番号（古い番号の見ているものは捨てる）
		EditLocks   map[string][]string `json:"editLocks"`   // 利用者が直している物（ブックの id → 物の id の並び。editlock.go）
		RecordLocks map[string][]string `json:"recordLocks"` // 利用者が直しているレコード（対象の種類の id → レコードの id の並び。editlock.go）
		// 利用者が直しているレコードのアノテーション（対象の種類の id → レコードの id → アノテーションの id の並び。editlock.go）
		RecordNoteLocks map[string]map[string][]string `json:"recordNoteLocks"`
		// 利用者が直しているブックのアノテーション（ブックかブックの外のバインダの id → アノテーションの id の並び。editlock.go）
		BookNoteLocks map[string][]string `json:"bookNoteLocks"`
		Tending       []string            `json:"tending"` // 窓が進めているレコードの id（tending.go）
		// 窓のどこかのブックスクリーン（見えていない物も）のステージに開いているステージエントリの id（AI にゴミ箱に入れさせない。trash.go）
		Opened []string `json:"opened"`
		Lang   string   `json:"lang"` // 窓の今の言語（裏窓と AI のアクションの言語にする。window.go の UserLang）
	}
	if !readJSON(w, r, &req) || !o.ownClient(w, r, req.Client) {
		return
	}
	if !o.Hub.SetView(req.Client, req.View, Locks{Edit: req.EditLocks, Records: req.RecordLocks, RecordAnnotations: req.RecordNoteLocks, BookAnnotations: req.BookNoteLocks, Tending: req.Tending}, req.Opened, req.Lang, req.Focused, req.Seq) {
		http.Error(w, "unknown client", http.StatusNotFound)
		return
	}
	writeJSON(w, map[string]any{})
}

func (o Options) hold(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Client  string             `json:"client"`
		Entries []string           `json:"entries"`
		Records []engine.RecordRef `json:"records"`
	}
	if !readJSON(w, r, &req) || !o.ownClient(w, r, req.Client) {
		return
	}
	pages, records, ok := o.Hub.Hold(req.Client, req.Entries, req.Records)
	if !ok {
		http.Error(w, "unknown client", http.StatusNotFound)
		return
	}
	answer := map[string]any{"records": records}
	if pages != nil {
		answer["pages"] = pages
	}
	writeJSON(w, answer)
}

func (o Options) assetPages(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Asset string `json:"asset"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	pages, err := o.Hub.AssetPages(req.Asset)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"pages": pages})
}

func (o Options) warnings(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Client   string          `json:"client"`
		Warnings json.RawMessage `json:"warnings"`
	}
	if !readJSON(w, r, &req) || !o.ownClient(w, r, req.Client) {
		return
	}
	ok, err := o.Hub.SetWindowWarnings(req.Client, req.Warnings)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if !ok {
		http.Error(w, "unknown client", http.StatusNotFound)
		return
	}
	writeJSON(w, map[string]any{})
}

// 窓が一度に書き残せる行の数と、1 行の長さ（窓が送る行で常駐のログが埋まらないように、超えた分は捨てる。行の数は画面が溜める上限 MAX_LOG_LINES と同じ）
const (
	maxLogLines = 50
	maxLogText  = 500
)

type logLine struct {
	At   string `json:"at"`
	Text string `json:"text"`
}

func (o Options) windowLog(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Client string    `json:"client"`
		Lines  []logLine `json:"lines"`
	}
	if !readJSON(w, r, &req) || !o.ownClient(w, r, req.Client) {
		return
	}
	writeLog(os.Stderr, req.Client, req.Lines)
	writeJSON(w, map[string]any{})
}

// writeLog は窓が書き残した行を、1 行ずつ常駐の時刻を付けて out に書く（改行は空白にする）
func writeLog(out io.Writer, client string, lines []logLine) {
	flat := func(s string, max int) string {
		s = strings.Join(strings.Fields(s), " ")
		if r := []rune(s); len(r) > max {
			s = string(r[:max]) + "…"
		}
		return s
	}
	if len(lines) > maxLogLines {
		lines = lines[len(lines)-maxLogLines:]
	}
	for _, l := range lines {
		fmt.Fprintln(out, stamp(), "window", flat(client, 20), "at", flat(l.At, 40)+":", flat(l.Text, maxLogText))
	}
}

// readJSON は本文を v に読む。読めなければ 400 を返して false
func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err == nil {
		err = json.Unmarshal(b, v)
	}
	if err != nil {
		http.Error(w, "the body is not JSON: "+err.Error(), http.StatusBadRequest)
		return false
	}
	return true
}
