// Package aiwire は、mcp・AI の側のコマンド（フック・watch）とホストのエンドポイント(MCP)（/api/ai/...）で同じでなければならない値と形（ヘッダの名前、答えの値、部品の食い違いの中身と文）
package aiwire

const (
	// ParticipantHeader は、MCP が join の呼び出しの結果で受けた参加の id を添えるヘッダ
	ParticipantHeader = "X-Matomezu-Participant"
	// NoticeHeader は、ホストが AI への知らせを返すヘッダ（値は URL エンコード）
	NoticeHeader = "X-Matomezu-Notice"
	// BranchHeader は、MCP が git のブランチを添えるヘッダ（値は URL エンコード。参加の id を添えるときはいつも添え、空はブランチが無い）
	BranchHeader = "X-Matomezu-Branch"
	// HostHeader は、MCP が AI のプログラムのプロセス id を添えるヘッダ（join も含めていつも）
	HostHeader = "X-Matomezu-Host"
	// HostSpaceHeader は、MCP が HostHeader のプロセス id の通じる範囲の印を添えるヘッダ（HostHeader を添えるときいつも。WSL と Windows で同じプロセス id を分ける）
	HostSpaceHeader = "X-Matomezu-Host-Space"
	// HostSessionHeader は、MCP が、AI のプログラムが MCP を立てたときのセッション id（分かるときだけ。/clear では変わらず、/clear のあとに MCP を立て直すと新しいセッション id になる）か、それが無く mcp.Options.CallSession なら、呼び出しが運んだ会話のセッション id を添えるヘッダ（送り先エッジに書く物で、参加の id が無い呼び出しでは、常駐がこれに結ばれた参加者を呼び出しの参加者にする）
	HostSessionHeader = "X-Matomezu-Host-Session"
	// CallSessionHeader は、呼び出しが会話の id を運ぶ（プロセスがいくつもの会話を持つことがある）AI のプログラムの MCP が、呼び出しを運んだ会話のセッション id を添えるヘッダ（_meta にあるときだけ。
	// 常駐は、呼び出しの参加者をその会話に結ばれた参加者に限る: 参加の id がほかの会話に結ばれていれば外し、無ければその会話に結ばれた参加者を引く。プロセス id では引かない。opencode の /new で参加者が移ったあとと、同じプロセスの参加していない会話のため）
	CallSessionHeader = "X-Matomezu-Call-Session"
	// CallSubagentHeader は、MCP が、呼び出したのが会話のサブエージェントだと分かるとき、サブエージェント自身の会話のセッション id を添えるヘッダ
	// （常駐は、親の会話に宛てた知らせをサブエージェントに渡さない。参加が外れた知らせはサブエージェントにも伝えるが、親の会話に伝えたとは数えない）
	CallSubagentHeader = "X-Matomezu-Call-Subagent"
	// CallToolUseHeader は、MCP が、呼び出しが運んだツールの呼び出しの id を添えるヘッダ（呼び出したのがサブエージェントかを、MCP でなくフックが知る AI のプログラムだけ。
	// 常駐は、フックが SubagentCallPath で知らせた id と照らす）
	CallToolUseHeader = "X-Matomezu-Call-Tool-Use"
	// SessionPidHeader は、MCP が、セッションと同じだけ生きるプロセスの id を名乗るヘッダ（居なくなればセッションが終わった。名乗らない MCP の参加者は、プロセスでは見ない）
	SessionPidHeader = "X-Matomezu-Session-Pid"
	// SessionPidSpaceHeader は、セッションのプロセスを名乗った MCP が、プロセス id が通じる範囲の印を添えるヘッダ（ホストが同じ印のときだけ、居るかを確かめる）
	SessionPidSpaceHeader = "X-Matomezu-Session-Pid-Space"
	// ModelHeader は、MCP が、呼び出しが運んだモデルを添えるヘッダ（値は URL エンコード。参加の id と一緒に、呼び出しの _meta にモデルがあったときだけ）
	ModelHeader = "X-Matomezu-Model"
	// ToolHeader は、MCP が、いま処理している MCP 公開ツールの名前を添えるヘッダ（MCP のほかの物は添えない。常駐が呼び出しの記録に使う）
	ToolHeader = "X-Matomezu-Tool"
	// JoinedMaxHeader は、MCP が、呼び出しの結果に添える参加を伝える文の字数の上限を添えるヘッダ（AI のプログラムが名乗った値。0 か無ければ上限なし）
	JoinedMaxHeader = "X-Matomezu-Joined-Max"
	// ExeReplacedHeader は、MCP が、自分を動かす matomezu の本体（matomezu run の中なら、run の本体も）が、起動したあとに入れ替わったときに添えるヘッダ（値は 1。
	// 入れ替わっていなければ添えない。動いている MCP は古い本体のまま動き続け、AI のプログラムは起動し直さないと新しい本体の MCP を立てない）
	ExeReplacedHeader = "X-Matomezu-Exe-Replaced"
	// WorkTitleHeader は、ホストが、呼び出しの参加者のセッション名に書く作業名を返すヘッダ（値は URL エンコード。書かないなら無い。
	// 呼び出しを終えたあとの作業名。MCP は、変わったら ADE のワークスペースの表示名に書く）
	WorkTitleHeader = "X-Matomezu-Work-Title"
	// VersionHeader は、常駐を呼ぶ matomezu（MCP・フック・watch・matomezu run など）が、自分の版を添えるヘッダ（いつも。開発の版も）。
	// 今の常駐は読まない。後の版の常駐が、更新の前から動いている古い版の呼び手を見分けるために添える
	VersionHeader = "X-Matomezu-Version"
)

// RefreshClear・RefreshCompact は、リフレッシュリクエストのやり方（会話のクリア・会話のコンパクト）。
// AI のプログラムの部品は、できるやり方を話しかけのフックで名乗り（RefreshModes）、常駐はリフレッシュリクエストをやり方ごとに部品に渡す
const (
	RefreshClear   = "clear"
	RefreshCompact = "compact"
)

// ClearInSame は、会話のクリアをしても、会話のセッション id が変わらないと、起こす知らせの通り道が名乗る値（GET /api/ai/watch?clearIn=...）。
// 名乗らなければ、クリアのあとは別の会話になる
const ClearInSame = "same"

// BulkMax は、AI が perform の 1 回で並べて頼めるアクションの数
const BulkMax = 10

// AdeWorkspaceMax は、参加の頼みが添える ADE のワークスペースの名前の、いちばん多い文字（コードポイント）の数（web/src/plugins/base/participant/ai-ui.ts の ADE_WORKSPACE_MAX と同じ）。
// MCP はこの数に切って添え、常駐は超えた頼みを断る
const AdeWorkspaceMax = 120

// 参加の頼みが添える、AI の作業フォルダに Git のリポジトリがあるか（分からなければ添えない）
const (
	RepositoryFound = "found" // ある
	RepositoryNone  = "none"  // 無い
)

// AI 間メッセージを受けたときの、いつ渡るか（send_message の答えの delivers）
const (
	DeliversNow      = "now"       // 起こす知らせを渡せる matomezu watch がつながっていて、すぐ渡す
	DeliversNextCall = "next-call" // 送り先の AI が次に matomezu を呼んだとき、常駐がその呼び出しの結果に添えて渡す
	DeliversUnknown  = "unknown"   // 分からない（古い版の常駐やほかのホストが受けた）
	// DeliversHostReturns は、ほかのホストへ届かず、送ったホストが未配達のメッセージとして持った（そのホストとつながったら送り直す）
	DeliversHostReturns  = "host-returns"
	DeliversUserApproval = "user-approval" // 送り先のホストの利用者が、画面で承認したら渡す
)

// KnownDelivers は、受け取った delivers の値 v を、知っている値に揃える（無いか知らない値なら DeliversUnknown）
func KnownDelivers(v string) string {
	if v == DeliversNow || v == DeliversNextCall || v == DeliversHostReturns || v == DeliversUserApproval {
		return v
	}
	return DeliversUnknown
}

// アセット（画像のバイト列）を受ける口（画面の /api/assets と AI の /api/ai/assets）の、大きさの上限と、受けない理由（答えの reason）
const (
	MaxAsset      = 25 << 20
	AssetTooLarge = "too-large" // 上限を超える
	AssetNotImage = "not-image" // 受ける種類の画像として読めない
)

// AI に渡す画像の長い辺（px）の上限と、ページを描くときに切り抜いた所を大きくする倍率の上限（常駐が断り、MCP も先に断る）
const (
	AIImageEdge  = 1568
	DrawMaxScale = 4
)

// AI に画像のページの画像を見せる口（/api/ai/pages/{page}/image）の、見せない理由（答えの reason）
const (
	ImageMissing  = "no-asset"    // 指す画像が置き場に無い
	ImageTooLarge = "too-large"   // 開くには大きすぎる
	ImageUnread   = "cannot-read" // 縮めるために開けない（動く WebP など）
	// ページを描いて見せるときの理由
	ImageNoBrowser  = "no-browser"  // 見えない形で起こせる Chrome・Edge が無い
	ImageCannotDraw = "cannot-draw" // ページの見せ方が描けない（印刷の形で描かない・要る追加プラグインを組めない）
	ImageNotDrawn   = "not-drawn"   // 描き終えなかった（ブラウザが止まった・時間を超えた）
)

// フックが POST /api/ai/context-use で知らせる値
const (
	// ContextUnknown は、フックが量か上限を読めなかったときに contextUse に書く値
	ContextUnknown = "unknown"
	// EventToolUsed は、event の、AI がツールを使い終えた（PostToolUse）知らせ
	EventToolUsed = "tool-used"
	// EventTurnEnded は、event の、AI のターンが終わった（Stop）知らせ
	EventTurnEnded = "turn-ended"
	// EventPermissionAsked は、event の、AI のプログラムがツールの使用の許可を利用者に求めた（PermissionRequest）知らせ
	EventPermissionAsked = "permission-asked"
	// EventPermissionAnswered は、event の、利用者がツールの使用の許可の問いに答えた知らせ（許した・断った。tool があればそのツールの問い、
	// どの問いへの答えか部品に分からなければ空で、求めている問いの全部）。答えた事が分かる部品だけが知らせる
	EventPermissionAnswered = "permission-answered"
)

// SubagentCallPath は、ツールを使う前のフックが、サブエージェントの呼び出しだと知らせる入口（POST。SubagentCall）。フックは答えを待ってから終わるので、MCP の呼び出しより先に届く
const SubagentCallPath = "api/ai/subagent-call"

// SubagentCall は、ツールの呼び出し ToolUse を、サブエージェント Subagent がする知らせ
type SubagentCall struct {
	ToolUse  string `json:"toolUse"`
	Subagent string `json:"subagent"`
}
