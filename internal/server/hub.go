package server

// Hub は常駐が持つ今の状態（ページとフォルダと設定とアノテーション）と、つながっている窓。
//
// アクションバルク（1 回の Perform）は 1 つずつ順に行い（鍵 mu）、変わったものを置き場所に 1 回で書いてから、つながっている全部の窓に同じ順で知らせる。
// 窓は自分で先に行ったアクションを、知らせ（client と seq）で確かめる。
//
// /api/events のイベント（data は JSON）:
//
//	hello     {"client", "build"} この接続の id と、常駐の版とデータの形と配る画面の印（{"version", "dataVersion", "web"?}。SetBuild の前は無い）。窓はアクションバルクにこの id と、自分で振った順の番号 seq を添えて送る
//	changed   {"pages": [{"id", "page"（消したなら "removed": true）, "version"}], "folders": [{"id", "folder"（同じ）, "version"}], "books", "library"?, "actionRows"?, "client", "seq", "by", "act", "actions",
//	          "settings"?, "annotations", "records": [{"subject", "id", "record"（消したなら "removed"）, "version"（消したなら 0）}], "counters"?, "recordAnnotations"?, "bookAnnotations"?, "window", "unreadableBooks", "results"}
//	          results は行ったアクションごとの結果（バルクの順。送った窓が、先に行わなかったアクションの結果を受け取る）。unreadableBooks は、この書き込みを確かめた後の読めないブックの全部（/api/data と同じ。毎回、全部）。1 回の Perform が変えた物の全部（何か変わったときだけ 1 つ）。pages・folders は変えた・足した・消したページとフォルダ（書庫ホームとフォルダも）、
//	          中身を持つ物を名乗った窓（POST /api/hold）には、その中に無いページを、ページメタだけの行（"page" がページメタと "unheld": true）にして送る。中身を持たないレコードも、後読みフィールドを抜いて "unheld": true を付けた行にする（record_hold.go）。
//	          books はそれらを持つブックの id（書庫ホームとフォルダは入らない）。library は、書庫の履歴に入るアクションが変えたページとフォルダごとの前と後（{"pages": {id: {"before", "after"}}, "folders": 同じ}。無い側は "none"）。送った窓は、先に行わなかったアクションを持つバルクの、書庫の履歴の段にする。
//	          actionRows は、フォローステップがバックヤードの中で変えたページとフォルダごとの、バルクの前と、アクションが自分で変えた分だけを当てた後（library と同じ形）。窓は、その後の値までを、まだ見ていない変更にする。
//	          client と seq は頼んだ窓とその番号（窓の外からなら空）。by は頼んだ物（"ai"・"window"・常駐が自分で行ったなら "host"）、act は 1 回の Perform の印、actions は行ったアクションの id の並び。
//	          settings は変わったときだけ、新しい設定。annotations はアノテーションが変わったページの id → 新しい並び（空の並びなら全部無くなった。ビジターの窓には、新しく見せるページの並びも。無ければ空の並び。bookAnnotations も同じ）。
//	          records は変えたレコード（郵便も。records.go）、counters は進めた番号の区切り（種類 → 区切り → 次の番号。進めたときだけ）。window は最後にフォーカスされた窓（無ければ空）。
//	          recordAnnotations はアノテーションが変わったレコードの新しい並び（[{"subject", "id", "annotations"}]。空の並びなら全部無くなった。変わったときだけ。ビジターの窓には、見せる種類のレコードの見せる種類の物だけ）
//	annotations {"page", "annotations"} Perform の外でページのアノテーションが変わった（並びが空なら全部無くなった）
//	record-annotations {"recordAnnotations"} Perform の外でレコードのアノテーションが変わった（changed の recordAnnotations と同じ形。ビジターの窓にも同じく絞って）
//	book-annotations {"bookAnnotations"} Perform の外でブック・ブックの外のバインダのアノテーションが変わった（changed の bookAnnotations と同じ形: id → 新しい並び。ビジターの窓には、見せるブックの見せる種類の物だけ）
//	ack       {"seq", "ok", "reason", "results"?, "library"?, "kind"?, "permission"?} 送った窓にだけ（results は行えたときの、アクションごとの結果。バルクの順。library は行えたときの、changed と同じ書庫の前と後。
//	          kind と permission は断ったときの、断りの種類と止めた認可ステップ）。そのアクションバルクを行い終えた（断ったなら ok が false）。そのバルクの changed のあとに届く
//	show      {"book", "page", "stage", "split"} 最後にフォーカスされた窓にだけ。そのブックを出す（Show）
//	plugins   {"version"} 追加プラグインが変わった（plugins.go。利用者の窓には、移した物・戻した物・移し替えた物の数なども。ビジターの窓には版だけ）。窓は読み直す
//	participant-calls {"participant", "at"} 参加者の最後に呼ばれた時刻（join_calls.go。30 秒以上あいたときだけ知らせる）
//	participant-ready {"participant"} 参加者が準備中でなくなった（フックが参加を伝えた、または join で MCP がセッション id を運んだ。join_session.go）
//	recorded-call {"record", "call"} 役 recorded-calls のレコード record の参加者が、MCP 公開ツールを呼び終えた（call はその呼び出しと結末。無ければ、レコードが無くなったので窓も消す。recorded_calls.go）
//	developer-log {} 実行ログに呼び出しが足されたか消されたか、窓の warning が変わった（入の間だけ。developer_log.go。中身は GET /api/developer-log で読む。ビジターの窓には送らない）
//	tended-records {"records"} どこかの窓が進めているレコードの id の並びが変わった（そのときの全部。tending.go）
//	participant-live {"participant", "model", "branch", "wake", "contextUse"} 参加者のモデル・ブランチ・起こす知らせの通り道・コンテキストの量（{"used", "aiScale"}）のどれかが変わった（そのときの全部。無い物は省く。join.go・model.go・context_use.go）
//	update-status {"state", "version", "latest"?, "checkedAt"?, "run"?, "hooksStopped"?} 新しい版の確かめの結果が変わった（update.go）
//	host-status {"hostId", "name", "osHostName", "open", "port"?, "addrs"?, "wsl"?, "failed"?, "wslProxy"?, "wslProxyAddrs"?, "screen", "firewall"?, "connect"?} ホストどうしの入口と LAN の画面の入口の様子が変わった（hosts.go の HostStatus）
//	host-peers {"paired", "found", "requests", "pairing"?} ほかのホストの様子（ペアリングしたホスト・見つけたホスト・届いたペアリングの頼み・頼んでいるペアリング）が変わった（peer_state.go の HostPeers）
//	pending-messages [PendingMessage...] 承認待ちの並びが変わった（届いた・承認・キャンセル・消えた。pending_message.go）。窓がつながったときに、あれば 1 度送る（窓は hello で空にする）
//	permission-asks [PermissionAsk...] 窓で答えられる許可の問いの並びが変わった（中身は載せない。permission_ask.go）。窓がつながったときに、あれば 1 度送る（窓は hello で空にする）
//	tool-denials [ToolDenialNote...] AI のプログラムの自動の判定に断られて止まった、その断りの並びが変わった（中身は載せない。tool_denial.go）。窓がつながったときに、あれば 1 度送る（窓は hello で空にする）
//	pane      {"live", "input"?, "running"?, "types"?} 内蔵ブラウザの窓にだけ。タブの鍵の様子が変わった（POST /api/pane/listen で受け始める。pane.go）
//	too-many-windows {} ビジターの窓が多すぎて受けられない（hello の代わりに 1 度送って閉じる。server_sse.go）
//	keep      {} keepAlive ごとに送る。窓は、これも含めて知らせが QUIET_MS（host-client/link-watch.ts）届かなければ、黙って切れたとみてつなぎ直す

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/npmreg"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

// bookOfPage は、ページ page を持っているブックの id（ゴミ箱の中のブックのページ・どのブックにも入っていないページ・無いページなら空。h.mu を持って呼ぶ）
func (h *Hub) bookOfPage(page string) string {
	if _, ok := h.pages[page]; !ok {
		return ""
	}
	book := h.bookOfEntry(page)
	if h.outOfSight(book) || h.inUnreadable(page) {
		return ""
	}
	return book
}

// bookShowingPage は、ページ page を見せるブックの id（bookOfPage の決まりに、見せない物 outOfSight を除く。隠しページは空。h.mu を持って呼ぶ）
func (h *Hub) bookShowingPage(page string) string {
	if h.outOfSight(page) {
		return ""
	}
	return h.bookOfPage(page)
}

// BookShowingPage は、ページ page を見せるブックの id（bookShowingPage と同じ決まり）
func (h *Hub) BookShowingPage(page string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.bookShowingPage(page)
}

// bookOn は、宛先 on のアクションを行うブックの id（宛先がページなら、そのページを持っているブック。bookOfPage の決まり。h.mu を持って呼ぶ）
func (h *Hub) bookOn(on *engine.On) string {
	if on.Page != "" {
		return h.bookOfPage(on.Page)
	}
	return on.Book
}

// BookOn は、宛先 on のアクションを行うブックの id（bookOn と同じ決まり）
func (h *Hub) BookOn(on *engine.On) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.bookOn(on)
}

// Hub は状態と窓をまとめる
type Hub struct {
	mu                     sync.Mutex
	updateMu               sync.Mutex                   // 新しい版の確かめ（update・latest・updateRun）の鍵。聞いている間は持たない
	tellPeersMu            sync.Mutex                   // ほかのホストの様子を窓に知らせる鍵（写しを取ってから送り終えるまで持つ。tellPeers）
	connectedMu            sync.Mutex                   // ペアリングしたホストとつながったと書き直すかを確かめてから書き終えるまで持つ鍵（同時に古いと見て二度書かない。noteConnected）
	peerAvatarBytes        map[string]int               // ペアリングしたホスト id → 起動のあとに置いた、そのホストのアバターの画像の合計の大きさ（connectedMu が守る。peer_avatar.go）
	update                 UpdateStatus                 // 新しい版の確かめの結果（update.go）
	latest                 LatestFunc                   // 新しい版を聞く口（無ければ確かめない）
	updateRun              *UpdateRun                   // 版を上げる口（無ければ画面から上げられない）
	stoppedHooks           map[aiwire.HooksOf]struct{}  // 更新したフックを止めている AI のプログラム（updateMu で守る。常駐を立て直すと忘れる）
	backups                atomic.Pointer[Backups]      // バックアップの口（backup.go。無ければ画面から扱えない）
	backupsChanging        sync.Mutex                   // バックアップの設定を、読んでから書くまで（backup.go の changeBackups）
	restoreFailed          atomic.Bool                  // 画面から頼んだリストアが入れ替えられずに終わった（backup.go）
	aiPrograms             atomic.Pointer[[]AIProgram]  // 部品を配る AI のプログラム（ai_programs.go。SetAIPrograms の前は nil）
	entrance               atomic.Pointer[hostEntrance] // ホストどうしの入口（hosts.go。SetHostEntrance の前は nil）
	screenURL              atomic.Pointer[string]       // このマシンの上の画面の URL（Handler が Options.URL を置く。窓が無いので封筒を断るとき、送ったホストに添える）
	build                  *Build                       // 常駐の版とデータの形と配る画面の印（hello で窓に知らせる。SetBuild）
	command                atomic.Pointer[string]       // 利用者が端末で打つ matomezu の名前（command.go）
	store                  storage.Storage
	engine                 *engine.Engine
	pages                  map[string]row       // ページの id → 本文と版（tables.go）
	folders                map[string]folderRow // フォルダの id → 本文と版と、エントリの id（tables.go）
	places                 map[string]string    // エントリ（ページかバインダ）の id → それを入れているフォルダの id（tables.go）
	order                  []string             // ブックの id の並び（AI に見せる一覧の順。読んだ順に、足したブックを後ろへ）
	settings               json.RawMessage
	lastLang               string                                // 利用者の窓が最後に知らせた今の言語（窓を閉じても覚えておく。メモリだけ。window.go の UserLang）
	annotations            map[string]json.RawMessage            // ページの id → アノテーションの並び（1 つも無いページは持たない）
	recordAnnotations      map[storage.RecordKey]json.RawMessage // レコードの種類と id → アノテーションの並び（1 つも無いレコードは持たない）
	bookAnnotations        map[string]json.RawMessage            // ブック（ブックの外のバインダも）の id → アノテーションの並び（1 つも無い物は持たない）
	roles                  map[string]string                     // 常駐が読む種類の役（participants・workrooms）→ 対象の定義の id（records.go）
	recordTables           map[string]map[string]recordEntry     // 対象の定義が足した種類のレコード（種類の id → id → レコード。records.go）
	kinds                  map[string]engine.Kind                // 今のプラグインのレコードの種類（種類の id → 索引キーの宣言と、AI に見せる一覧の決まり。records.go の syncKinds）
	counters               map[string]map[string]int64           // 番号を振る種類の、区切り → 次の番号（種類の id → 区切り → 次の番号。records.go）
	recordedCalls          map[string][]recordedCall             // 役 recorded-calls のレコードの id → その参加者の呼び出し（古い順。メモリだけ。recorded_calls.go）
	tended                 []string                              // どこかの窓が進めているレコードの id（最後に窓へ知らせた並び。tending.go）
	developerLog           developerLog                          // 実行ログの持ち物（メモリだけ。developer_log.go）
	recordedCallSeq        int64                                 // 記録した呼び出しの番号の最後（recorded_calls.go）
	handoffUnread          map[string]bool                       // 会話を空にする頼みが有るかを、最後に訊いたときに読めなかった参加者（handoffDueHeld が書く。読めるまで、キューの頼みを捨ても渡しもしない）
	participantNotes       map[string]participantNote            // 参加者の id → 常駐だけが持つ参加者の記録（join.go。結ぶのは join_session.go、呼ばれたのは join_calls.go）
	joinMu                 sync.Mutex                            // 参加の頼みを 1 つずつ受ける（join.go）
	rejoin                 rejoinPasses                          // 開発用の、前もって承認した再参加（rejoin_pass.go。リリースの実行ファイルには無い）
	departures             []departure                           // 外れた・断られた・キャンセルされた参加者の、その会話にまだ伝えていない記録（古い順。departure.go。置き場所に残す）
	heardModels            recent[heardModel]                    // セッション id → 誰にも結ばれていないうちにフックが知らせたモデル（heardModelsMax 件まで。model.go。残さない）
	heardContexts          recent[heardContext]                  // セッション id → 誰にも結ばれていないうちにフックが知らせたコンテキストの量（heardContextsMax 件まで。context_use.go。残さない）
	clients                map[string]*client                    // 窓（window.go）
	conns                  map[string]*conn                      // 画面とのつながりの全部（窓のつながりも）。知らせと中身を持つ物はこちらで見る
	visitorAssets          map[string]bool                       // ビジターに見せてよいと分かったアセットの id（visitor.go。見せない物を決め直すか、隠しページかが変わると忘れる）
	visitorAssetsChanges   int64                                 // visitorAssets を最後に数えたときの、置き場所に書いた行の数（store.Changes。visitor.go）
	visitorHanded          map[string]bool                       // ビジターの窓に渡したページとフォルダの行の id（visitor.go。見せない所へ移るか消えたときだけ、消した知らせを送る。窓ごとでなく、ビジターの窓が 1 つも無くなると捨てる）
	visitorHidden          map[string]bool                       // ビジターの窓に見せない書庫の id（visitor.go。一番上のフォルダの行かプラグインが変わると決め直す。決められなければ nil）
	visitorAnnotationKinds map[string]bool                       // ビジターの窓に見せるアノテーションの種類の id（visitor.go。同じ）
	recordBounds           map[recordKey]string                  // 書庫のエントリに結び付く種類（対象の定義の boundEntry）のレコード → 結び付くエントリの id
	visitorHandedRecords   map[recordKey]bool                    // recordBounds のうち、ビジターの窓に渡したレコード（visitorHanded と同じく使い、同じ時に捨てる）
	windowsGoneAt          time.Time                             // つながっている窓が 0 になった時刻（初めは起動した時刻。window.go の noWindow）
	answeringGoneAt        time.Time                             // 許可の問いに答えられる窓が 0 になった時刻（初めは起動した時刻。window.go の noAnsweringWindow）
	refusedNoWindow        bool                                  // 窓が無いのでほかのホストからの封筒を断ったか（窓が開いたら、ペアリングしたホストみなとつながりを確かめ直す。window.go の Join）
	wakeLines              map[*wakeLine]struct{}                // AI を起こす知らせの通り道（watch.go）
	programSessions        map[startedProgram]programSessions    // 起こす知らせの通り道を開いた AI のプログラム → 立てたあとに動かした会話（watch.go。置き場所に残す。wake_kept.go）
	checksReplies          map[string]bool                       // 参加者の id → 呼び出しの結果に載せた知らせが AI に渡ったかを、フックが確かめると名乗った（replied.go）
	subagentCalls          []aiwire.SubagentCall                 // フックが知らせた、サブエージェントの呼び出し（古い順。subagent_calls.go）
	wakeQueue              map[string][]wakeItem                 // 参加者の id → 受け取られるまで持つ、起こす知らせのキュー（watch.go）
	wakeSeq                int64                                 // 起こす知らせの番号の最後（watch.go）
	wakeAct                string                                // 今配っている知らせを出したアクションバルクの番号（perform.go が配る間だけ。キューに入れる知らせに付ける。watch.go）
	wakeLineSeq            int64                                 // 起こす知らせの通り道の番号の最後（watch.go）
	wakeAbsent             map[string]map[int64]bool             // 参加者の id → その会話が無い（absent）と答えた起こす知らせの通り道の番号の集まり（watch.go。その通り道で次に渡せたら・切れたら・届かなくなったら消す）
	wakeShown              map[string]string                     // 参加者の id → 窓に知らせた、起こす知らせの通り道の様子（none は持たない。watch_lines.go の wakeStateLocked）
	refreshShown           map[string][]string                   // 参加者の id → 窓に知らせた、リフレッシュリクエストのやり方（watch_lines.go の refreshModesLocked）
	clearedInPlace         map[string]string                     // 参加者の id → 同じ会話のまま空になったと見た会話のセッション id（あとから失敗の報告が来たら伝える。次の頼みを渡すまで。メモリだけ。refresh.go）
	refreshReady           map[string]bool                       // 参加者の id → ターンが正常終了し、watch 側へリフレッシュリクエストを流してよい状態（メモリだけ。refresh.go）
	clearing               map[string]*clearingInPlace           // 参加者の id → 同じ会話のまま空にする頼みを流した watch の様子（メモリだけ。refresh.go）
	compacting             map[string]*wakeLine                  // 参加者の id → 会話のコンパクトの頼みを流した watch の通り道（メモリだけ。refresh.go）
	wakeLostAt             map[string]time.Time                  // 参加者の id → つながっていた通り道が切れた時点（つながるか、呼ばれたら消す。watch.go）
	watchToldAt            map[string]time.Time                  // 参加者の id → 通り道が無いので watch を動かすよう、AI に最後に伝えた時点（つながるか、会話が移ったら消す。watch_due.go）
	startedAt              time.Time                             // 常駐が起動した時点
	offscreen              map[aiProgram]toldSessions            // AI のプログラム → 利用者と話している所のどこにも出ていないと伝えたセッションの集まり（メモリだけ。offscreen.go）
	offscreenTold          map[string]bool                       // 最後に知らせた、出ていないセッションの集まり（offscreen.go）
	offscreenTimer         *time.Timer                           // 次に出ていないセッションの集まりが古くなる時点のタイマー（offscreen.go）
	clearable              map[aiProgram]toldSessions            // AI のプログラム → 今会話のクリアができると伝えたセッションの集まり（メモリだけ。clearable.go）
	clearableTimer         *time.Timer                           // 次にクリアできるセッションの集まりが古くなる時点のタイマー（clearable.go）
	waitingShown           map[string]int                        // 参加者の id → 窓に知らせた、未配達のメッセージ（AI 未達）の数（0 は持たない。waiting_wakes.go）
	programsKept           json.RawMessage                       // 置き場所に書いた、AI のプログラムの後の会話の残す形（wake_kept.go）
	wakesKept              json.RawMessage                       // 置き場所に書いた、起こす知らせのキューの残す形（変わったときだけ書く。wake_kept.go）
	lentWakes              []string                              // 起こす知らせの通り道に貸した知らせの文の、新しい物（watch_lent.go の WokenBy が照らす）
	seenEnvelopes          recent[struct{}]                      // キューに入れた AI 間メッセージの封筒の id（seenEnvelopesMax 件まで。message.go。二度入れない）
	sentAway               recentKept[sentAway]                  // ほかのホストへ運んだ、AI が送り手の AI 間メッセージの控え（送り先のホストと封筒の id から。seenEnvelopesMax 件まで。leavers.go。置き場所に残す。resident_kept.go）
	replies                recentKept[replyWait]                 // リプライを待つ AI 宛ての封筒の id → リプライを受けるレシーバーと受けた参加者（repliesMax 件まで。receiver.go。置き場所に残す。resident_kept.go）
	rallies                map[rallyKey]int                      // AI ラリーの向き → 利用者トリガートークの後に起こした数（rally.go）
	ralliesStopped         map[rallyKey]bool                     // 上限で止め、送り先に知らせた AI ラリーの向き（rally.go）
	ralliesSent            map[rallySentKey]int                  // ほかのホストへ送った向き → 送り手の利用者トリガートークの後に送った数（rally.go）
	undeliveredWaits       recentKept[pendingReceive]            // ほかのホストで承認を待つかもしれない、届かなかった結果の先を書いた 1 通（undeliveredWaitKey → その先。peer_payload.go。置き場所に残す。resident_kept.go）
	hostQueues             hostQueues                            // ほかのホストへ運ぶのを待つ matomezu ペイロード（ホストごと。peer_payload.go）
	stalls                 map[string]stallNote                  // 参加者の id → 停滞の様子と、決めるのに要る常駐だけが知る様子（stall.go）
	worktreeAt             map[string]worktreeValue              // 参加者の id → フックが読んだ居る所の worktree の値（worktree.go）
	worktreeTold           map[worktreePair]bool                 // worktree 重複通知を送った参加者の組（worktree.go）
	worktreeFarTold        map[worktreeFar]bool                  // worktree 重複通知を送った、参加者と同機ホストのワークルームの組（worktree_far.go）
	pending                []pendingMessage                      // 承認待ちの AI 間メッセージ（届いた順。置き場所に残す。pending_message.go）
	received               recentKept[receivedID]                // ほかのホストから受けた、レシーバー宛ての封筒（ホストごとに receivedPerHost 件まで。peer_payload.go の receiveOnce。置き場所に残す。resident_kept.go）
	receivedKept           json.RawMessage                       // 置き場所に書いた、受けた封筒の残す形（resident_kept.go）
	repliesKept            json.RawMessage                       // 置き場所に書いた、リプライを待つ 1 通の残す形（resident_kept.go）
	sentAwayKept           json.RawMessage                       // 置き場所に書いた、AI が送り手の 1 通の控えの残す形（resident_kept.go）
	undeliveredWaitsKept   json.RawMessage                       // 置き場所に書いた、承認を待つかもしれない 1 通の残す形（resident_kept.go）
	pendingKept            json.RawMessage                       // 置き場所に書いた、承認待ちの残す形（pending_message.go）
	next                   int
	actionNow              time.Time                 // 前に、時点の無いアクションに入れた時点（Perform。時計が後ろへ戻っても、これより後にする）
	ticks                  int64                     // フォーカスの順を振る数
	viewed                 chan struct{}             // 窓が見ているものを知らせたら閉じて、作り直す（WaitWindow）
	plugins                []*plugin.Bundle          // 足した追加プラグイン（plugins.go）
	dropped                []droppedPlugin           // 立つときに読めずに外した追加プラグイン（plugin_problems.go）
	unreadableOwners       map[string][]string       // 読めない物のフォルダの直下の物ごとの、読めない原因の定義のプラグイン（書庫を整えるたびに組む。plugin_problems.go）
	startMigrated          []engine.Migrated         // 起動したときに版を移し替えたページとレコードの数（最初にデータを読んだ利用者の窓に 1 回だけ知らせる。TakeStartMigrated）
	recordsMigrated        []engine.Migrated         // 種類を伝えたときに版を移し替えたレコードの数（まだ窓への知らせに添えていない物。records.go の matchRecordVersions）
	versionLines           []engine.Warning          // 今の定義と違う版で書いて使わないレコードの warning の 1 行ずつ（W042・W025。records.go の matchRecordVersions）
	copyLines              []engine.Warning          // 移し替えられないページの写しを持つレコードの warning の 1 行ずつ（W043。records.go の matchPageCopies）
	importStops            archiveStops              // プロジェクトのインポートをやめる口（h.mu を持たずに引く）
	hiddenRecords          map[recordKey]bool        // 今の定義と違う版で書いて使わないレコード（読む口に出ない。同じ id へ書くアクションは断る。records.go の matchRecordVersions）
	windowWarned           map[string][]string       // 窓ごとの、その窓が見つけた定義の warning（置けなかったウィジェット）のあるプラグイン（plugin_problems.go）
	pluginsVersion         int64                     // 追加プラグインが変わるたびに進む
	disabled               []string                  // 無効で組んだ追加プラグインの id: 利用者が有効にしていない物と、依存先が足りない物（エンジンが無効で組んだ物）
	unmet                  map[string][]plugin.Unmet // 依存先が足りない追加プラグインごとの、足りない依存先（利用者が無効にした物は入れない。plugins.go）
	failed                 map[string]string         // 利用者が有効にしたのに組めず、無効で組んだ追加プラグインごとの訳（plugins.go）
	pluginsDir             string                    // 入れた追加プラグインを置く、保管庫フォルダの plugins（空なら入れられない。plugin_install.go）
	tempDir                string                    // アーカイブの zip など、作業のあいだだけ使う一時ファイルを置くフォルダ（空なら置けない）
	bundled                bundledPlugins            // 同梱プラグイン（plugin_bundled.go）
	installMu              sync.Mutex                // 入れる・外すを 1 つずつにする（写す間は h.mu を持たない）
	staged                 map[string]stagedSource   // 画面が読んだ、インストールする前の入れる元（印から。plugin_stage.go。installMu を持って触る）
	npmConfig              func() npmreg.Config      // npm から取るときのレジストリと認証（取るたびに npm の設定を読む。テストは別のレジストリに）
	enabled                []EnabledPlugin           // 有効のプラグインの id と追加プラグインの版（ペアリングしたホストに知らせた物。変わったら知らせる。ビルトインプラグインの版は入れない）
	catalogWarned          []string                  // 機能台帳の値ごとの操作（catalog_runs.go）を行えなかったプラグインの id（同じプラグインが重なりうる）
	catalogLang            string                    // 機能台帳の値ごとの操作を最後に行った言語（設定が変わっても、言語が同じなら行い直さない）
	catalogHidden          map[string]bool           // 結び付く値が機能台帳に無い間、書庫に出さないブックの id
	catalogProviders       map[string]string         // 機能台帳の値に結び付くブックの id → その値のプラグインの id
	// warning のあるブックの id → そのブックの warning（ブックごと読めない W005・W006・読めないページを持つ W027〜W029・一部に無い物がある W007）。読めるかは今のプラグインで決まる値なので DB には残さず、
	// 起動したときとプラグインが変わったときに全部、ブックを書いたときにその 1 冊を確かめ直す
	bookWarnings map[string]engine.BookWarning
	// warning のあるブックの外のページの id → その warning の 1 行（読めるが機能台帳に無い物を持つ W007）。起動したときとプラグインが変わったときに全部、
	// ページを書いたとき・ブックの外のページになったときにそのページを確かめ直し、ブックの外のページでなくなったら外す
	pageWarnings map[string]engine.Warning
	// 効かないアノテーション（種類が無い W018・形が合わない W019）の warning の、付いているページの id → 1 行ずつ。起動したとき・プラグインが変わったとき・
	// ゴミ箱や読めない物のフォルダから物が出たときに全部、warning の有るページのアノテーションを書いたときにそのページを確かめ直す（holdAnnotations）
	annotationWarnings map[string][]engine.Warning
	// 書庫の木の決まりが破れているときの warning の 1 行（W030。守っていれば空。tables.go の checkLibrary）
	libraryWarning engine.Warning
	// unreadableWarning は、読めない物のフォルダに物が在れば、その warning（W032）の 1 行（無ければ空。unreadable.go）
	unreadableWarning engine.Warning
	// settleWarning は、書庫を整える（読めない物を移す・戻す）のに失敗している間の warning（W033）の 1 行（失敗していなければ空。unreadable.go）
	settleWarning engine.Warning
	// 効かないレコード（種類が無い W024・形が合わない W025。郵便は種類が無い W022・形が合わない W023）の warning の 1 行ずつ（レコードごと）。
	// 起動したとき・プラグインが変わったときに全部、アクションがレコードを変えたときに変えたレコードだけを確かめ直す（records.go）
	recordLines map[recordKey][]engine.Warning
	// 窓が見つけて知らせた warning（窓のつながりの id → warning の 1 行ずつ。warnings.go）。窓が離れたら消す
	windowWarnings map[string][]engine.Warning
	performed      recent[Performed] // 最近行ったアクションバルクの番号（Perform の Key）→ その結果（performedKeys 件まで。窓の物は起動し直しても残す。loadPerformed）
	acts           int64             // 行ったアクションの数（changed の知らせの act の後ろ。1 回の Perform に 1 つの印）
	actPrefix      string            // changed の知らせの act の前（起動ごとに違う値。起動し直しても、前の act と重ならない）
	aiEditTickets  []AIEditTicket    // AI 編集チケットの全部（古い順。ai_edit_tickets.go）
	// 今の機能台帳のシステムフォルダの定義の id → AI に見せる名前（英語）と中に映すバックヤードの行（read_folder の名前と中身。起動したときとプラグインが変わったときに読み直す）
	systemFolders map[string]engine.SystemFolder
	// AI ごとの部品が、それを動かす matomezu より新しいと AI に伝えたセッション → 伝えた食い違い（part_mismatch.go）
	partMismatchTold map[string]string
}

// Build は、常駐の版と、書くデータの形の番号と、配る画面の印（WebPrint。無ければ空）。窓は開いたときの物と、つなぎ直したときの物を比べ、違えば読み直しを促す
type Build struct {
	Version     string `json:"version"`
	DataVersion int    `json:"dataVersion"`
	Web         string `json:"web,omitempty"`
	Restored    string `json:"restored,omitempty"` // データを最後に入れ替えた印（入れ替えたことが無ければ空。窓は、開いたときと違えば、データの形が違うときと同じく扱う）
}

// WebPrint は、配る画面の印: index.html の sha256 の頭 12 桁（画面をビルドし直せば、中で読む js・css の名前が変わるので変わる）。index.html が無ければ空
func WebPrint(web fs.FS) string {
	index, err := fs.ReadFile(web, "index.html")
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(index)
	return hex.EncodeToString(sum[:])[:12]
}

// SetBuild は、hello で窓に知らせる常駐の版とデータの形と配る画面の印を入れる
func (h *Hub) SetBuild(b Build) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.build = &b
}

// NewHub は置き場所から状態を読む。added は、立つときから足す追加プラグイン（書庫を整え、確かめる前に組む。組めない物は足さずに、理由をログに書く）
func NewHub(store storage.Storage, eng *engine.Engine, added ...*plugin.Bundle) (*Hub, error) {
	return NewHubReinstalled(store, eng, nil, added...)
}

// NewHubReinstalled は NewHub。reinstalled は、added のうち立つときに入れ直した物の id（無効に戻す）
func NewHubReinstalled(store storage.Storage, eng *engine.Engine, reinstalled []string, added ...*plugin.Bundle) (*Hub, error) {
	settings, err := store.Settings(user)
	if err != nil {
		return nil, err
	}
	annotations, err := store.Annotations()
	if err != nil {
		return nil, err
	}
	recordAnnotations, err := store.RecordAnnotations()
	if err != nil {
		return nil, err
	}
	bookAnnotations, err := store.BookAnnotations()
	if err != nil {
		return nil, err
	}
	noteBody, err := store.ParticipantNotes(user)
	if err != nil {
		return nil, err
	}
	notes := map[string]participantNote{}
	if noteBody != nil {
		if err := json.Unmarshal(noteBody, &notes); err != nil {
			return nil, err
		}
	}
	// リフレッシュリクエストの覚えは常駐だけが持つ記録で、起動し直すと消える（置き場には次に参加者のメモを書くときに消える）
	for id, n := range notes {
		n.RefreshDue, n.RefreshLent = refreshDue{}, refreshLent{}
		notes[id] = n
	}
	departed, err := store.Departures(user)
	if err != nil {
		return nil, err
	}
	var departures []departure
	if departed != nil {
		if err := json.Unmarshal(departed, &departures); err != nil {
			return nil, fmt.Errorf("the departures cannot be read: %w", err)
		}
	}
	stored, err := store.AIEditTickets()
	if err != nil {
		return nil, err
	}
	var aiEditTickets []AIEditTicket
	if stored != nil {
		if err := json.Unmarshal(stored, &aiEditTickets); err != nil {
			return nil, fmt.Errorf("the AI edit tickets cannot be read: %w", err)
		}
	}
	h := &Hub{store: store, engine: eng, pageWarnings: map[string]engine.Warning{}, settings: settings, annotations: annotations, recordAnnotations: recordAnnotations, bookAnnotations: bookAnnotations, participantNotes: notes, departures: departures, clients: map[string]*client{}, conns: map[string]*conn{}, visitorHanded: map[string]bool{}, recordBounds: map[recordKey]string{}, visitorHandedRecords: map[recordKey]bool{}, windowsGoneAt: time.Now(), answeringGoneAt: time.Now(), startedAt: time.Now(), viewed: make(chan struct{}), bookWarnings: map[string]engine.BookWarning{}, windowWarnings: map[string][]engine.Warning{}, windowWarned: map[string][]string{}, aiEditTickets: aiEditTickets, actPrefix: strconv.FormatInt(time.Now().UnixNano(), 36)}
	if err := h.loadTables(); err != nil {
		return nil, err
	}
	if err := h.loadWakes(); err != nil {
		return nil, err
	}
	if err := h.loadProgramSessions(); err != nil {
		return nil, err
	}
	if err := h.loadPending(); err != nil {
		return nil, err
	}
	h.markKeptEnvelopesSeen()
	if err := h.loadReplies(); err != nil {
		return nil, err
	}
	if err := h.loadReceived(); err != nil {
		return nil, err
	}
	h.settleKeptMessages()
	if err := h.loadUndeliveredWaits(); err != nil {
		return nil, err
	}
	if err := h.loadPerformed(); err != nil {
		return nil, err
	}
	if err := h.loadSentAway(); err != nil {
		return nil, err
	}
	if err := h.loadHeldMessages(); err != nil {
		return nil, err
	}
	if err := h.loadRecords(); err != nil {
		return nil, err
	}
	h.startPlugins(added, reinstalled)
	if err := h.loadRoles(); err != nil {
		return nil, err
	}
	if err := h.syncKinds(); err != nil {
		return nil, err
	}
	if err := h.loadVisitorShown(); err != nil {
		return nil, err
	}
	h.loadSystemFolders()
	if err := h.judgeBooksInParts(); err != nil {
		// 下準備なので、失敗しても続ける。起動を止めるかは、このあとの確かめ（読めない物のフォルダの中のブックを除く）が決める
		fmt.Fprintln(os.Stderr, "engine: could not check the books in parts:", err)
	}
	// 書庫を整える（読めない物を移す・戻す、足りないシステムフォルダを足す、名前の重なりに番号を付ける）
	_, _, pages := h.settleLibrary(true)
	h.startMigrated = h.takeRecordsMigrated(pages)
	if err := h.checkBooksAndOutsidePages(); err != nil {
		return nil, err
	}
	h.checkLibrary()
	h.dropUnusedAssets()
	if err := h.checkAnnotations(); err != nil {
		return nil, err
	}
	if err := h.checkRecords(); err != nil {
		return nil, err
	}
	if err := h.dropStrayRecipients(); err != nil {
		return nil, err
	}
	h.runCatalog(catalogStartup)
	h.armHeldMessages()
	return h, nil
}

// checkBooksAndOutsidePages は、全部のブックとブックの外のページを今のプラグインで確かめ直す（h.mu を持って呼ぶ）
func (h *Hub) checkBooksAndOutsidePages() error {
	if err := h.checkBooks(h.order); err != nil {
		return err
	}
	return h.checkOutsidePages(h.pagesNotInBooks())
}

// checkOutsidePages は、ids のうちブックの外のページ（pagesNotInBooks）を今のプラグインで確かめ、warning のあるページの一覧を直す（読めるが機能台帳に無い物を持つ W007。新しい warning は常駐のログに書く）。
// ブックの外のページでなくなったページ（消えた・ブックへ入った・ゴミ箱に入った・読めない物になった）の warning は外す（h.mu を持って呼ぶ）
func (h *Hub) checkOutsidePages(ids []string) error {
	outside := map[string]bool{}
	for _, id := range h.pagesNotInBooks() {
		outside[id] = true
	}
	maps.DeleteFunc(h.pageWarnings, func(id string, _ engine.Warning) bool { return !outside[id] })
	ids = slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return !outside[id] })
	if len(ids) == 0 {
		return nil
	}
	bodies := make([]json.RawMessage, 0, len(ids))
	for _, id := range ids {
		bodies = append(bodies, h.pages[id].body)
	}
	found, err := h.engine.CheckOutsidePages(bodies)
	if err != nil {
		return err
	}
	for _, id := range ids {
		line, ok := found[id]
		if ok && h.pageWarnings[id] != line {
			fmt.Fprintln(os.Stderr, "warning:", line)
		}
		if ok {
			h.pageWarnings[id] = line
		} else {
			delete(h.pageWarnings, id)
		}
	}
	return nil
}

// checkBooks は ids のブックを今のプラグインで確かめ、warning のあるブックの一覧を直す。新しい warning は常駐のログに書く。
// 読めない物のフォルダに移ったブックは確かめない（1 冊ずつの warning にせず、読めない物の warning W032 にまとめる。h.mu を持って呼ぶ）
func (h *Hub) checkBooks(ids []string) error {
	shown := slices.DeleteFunc(slices.Clone(ids), h.inUnreadable)
	found, err := h.engine.CheckBooks(h.rowsOf(shown))
	if err != nil {
		return err
	}
	h.holdBookWarnings(ids, found)
	return nil
}

// judgeBooksInParts は、全部のブックを本文の大きさで分けて確かめ、エンジンに 1 冊ごとの判定を覚えさせる（答えは使わない）。
// このあと全部を一度に渡す計算（書庫を整える・全部のブックの確かめ）は、覚えた判定を使い回すので、ブックを判定し直さない。
// 冊をまたぐ確かめ（同じ id のページを持つブック）は分けると見つからないので、全部の確かめは別に行う
// （h.mu を持って呼ぶか、起動の途中で呼ぶ）
func (h *Hub) judgeBooksInParts() error {
	sizes := make([]int, len(h.order))
	for i := range h.order {
		pages, folders := h.rowsOf(h.order[i : i+1])
		for _, body := range slices.Concat(pages, folders) {
			sizes[i] += len(body)
		}
	}
	parts := engine.PartsBySize(len(sizes), func(i int) int { return sizes[i] })
	if len(parts) < 2 {
		return nil
	}
	for _, p := range parts {
		if _, err := h.engine.CheckBooks(h.rowsOf(h.order[p[0]:p[1]])); err != nil {
			return err
		}
	}
	return nil
}

// Data は設定とアノテーション（ページの id → 並び）。ページとフォルダは Tables
func (h *Hub) Data() (json.RawMessage, map[string]json.RawMessage) {
	h.mu.Lock()
	defer h.mu.Unlock()
	annotations := make(map[string]json.RawMessage, len(h.annotations))
	for id, list := range h.annotations {
		annotations[id] = list
	}
	return h.settings, annotations
}

// ListedBook は、一覧に出すブック 1 冊（本文を組まずに、フォルダの行から読む。Version はブックのフォルダの版）
type ListedBook struct {
	ID      string
	Title   string
	Version int64
}

// Book は、組んだブック 1 冊（エンドポイント(MCP)などに渡す。Version はブックのフォルダの版）
type Book struct {
	ID      string
	Body    json.RawMessage
	Version int64
}

// AIBooks は、AI の MCP 公開ツールの一覧に出すブック（AI と CLI に見せない物と、バックヤードの中のブックを除く）を、並びの順に返す
func (h *Hub) AIBooks() []ListedBook {
	h.mu.Lock()
	defer h.mu.Unlock()
	books := make([]ListedBook, 0, len(h.order))
	for _, id := range h.order {
		if h.hasBook(id) && !h.outOfSight(id) && !h.unshown(id) {
			f := h.folders[id]
			books = append(books, ListedBook{ID: id, Title: bodyTitle(f.body), Version: f.version})
		}
	}
	return books
}

// hasBook は、ブック id が置き場所にあるか（ゴミ箱の中のブックも。h.mu を持って呼ぶ）
func (h *Hub) hasBook(id string) bool {
	f, ok := h.folders[id]
	return ok && f.isBook()
}

// Book は 1 冊のブック（無いかゴミ箱の中のブックなら nil）。本文の並びは、見せない物 outOfSight（隠しページ）を除いた並び（shownLineup）
func (h *Hub) Book(id string) *Book {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !h.hasBook(id) || h.outOfSight(id) {
		return nil
	}
	return &Book{ID: id, Body: shownBody(h.assemble(id), h.outOfSight), Version: h.folders[id].version}
}

// AISettings は AI が読む設定（engine.AISettings）
func (h *Hub) AISettings() (json.RawMessage, error) {
	settings, _ := h.Data()
	return h.engine.AISettings(settings)
}

// AICatalog は MCP 公開ツールの actions が返す物。ids が無ければ一覧の版と目次（今の warning を添える）、あれば ids の物の全文（engine.AICatalogIndex・AICatalogEntries）
func (h *Hub) AICatalog(ids []string) json.RawMessage {
	if len(ids) > 0 {
		return withDevGuides(h.engine.AICatalogEntries(ids), devGuidesFile())
	}
	return withWarnings(withDevGuides(h.engine.AICatalogIndex(), devGuidesFile()), h.Warnings())
}
