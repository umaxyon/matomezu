package peer

// ホストどうしの入口の口の道（受ける口は server の hosts_routes.go が登録する）
const (
	PairingPath   = "/peer/v1/pairing"          // ペアリングの頼み（Unpinned）
	HelloPath     = "/peer/v1/hello"            // 様子を問う（GET）・変わったと知らせる（POST）
	AvatarPath    = "/peer/v1/avatar"           // ホストのアバター
	AssetPath     = "/peer/v1/assets/{id}"      // 封筒が添えたアセット 1 つ（取るときは {id} をアセットの id にする）
	CarryFilePath = "/peer/v1/carry-files/{id}" // 封筒が添えた運搬ファイル 1 つ（取るときは {id} をその id にする）
	ReversePath   = "/peer/v1/reverse"          // リバース接続を張る頼み
	UnpairPath    = "/peer/v1/unpair"           // ペアリングを解く知らせ
	MessagePath   = "/peer/v1/message"          // AI 間メッセージの封筒 1 通
	DroppedPath   = "/peer/v1/message-dropped"  // 送られた AI 間メッセージを、受け取られる前に捨てた知らせ
	WorkroomsPath = "/peer/v1/workrooms"        // ワークルームの写しを問う（GET）・変わったと知らせる（POST）
	PluginsPath   = "/peer/v1/plugins"          // 有効のプラグインを問う（GET）・変わったと知らせる（POST）
	WorktreePath  = "/peer/v1/worktree"         // 同機ホストに、worktree（環境をまたぐ値）に居る参加者のワークルームを問う（POST）
)
