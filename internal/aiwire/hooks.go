package aiwire

import "encoding/json"

// フックと見張りが常駐へ送る先。常駐の登録では HTTP のメソッドと / を前に付ける。
const (
	AwaitingPath       = "api/ai/awaiting"
	WatchPath          = "api/ai/watch"
	TalkedPath         = "api/ai/talked"
	WorkTitlePath      = "api/ai/work-title"
	RefreshDuePath     = "api/ai/refresh-due"
	CompactedPath      = "api/ai/compacted"
	ReloadDuePath      = "api/ai/reload-due"
	OpenChoicePath     = "api/ai/open-choice"
	HandoffDuePath     = "api/ai/handoff-due"
	ModelPath          = "api/ai/model"
	RepliedNoticesPath = "api/ai/replied-notices"
	HeardRepliesPath   = "api/ai/replied-notices/heard"
	OffscreenPath      = "api/ai/offscreen"
	ClearablePath      = "api/ai/clearable"
	ContextUsePath     = "api/ai/context-use"
	WorktreeEditPath   = "api/ai/worktree-edit"
)

// SessionRequest は、セッション id だけを送る問い合わせ。
type SessionRequest struct {
	SessionID string `json:"sessionId"`
}

// TalkedCandidates は会話の記録で見つけた参加の候補。移動後の会話はこの部分だけを送る。
type TalkedCandidates struct {
	SessionID  string   `json:"sessionId"`
	Candidates []string `json:"candidates,omitempty"`
	Moved      bool     `json:"moved,omitempty"`
	JoinedMax  int      `json:"joinedMax,omitempty"` // 参加を伝える文の字数の上限。0 は上限なし
	Joined     string   `json:"joined,omitempty"`    // JoinedApart なら参加を伝える文を分けて答える
}

// TalkedSession はターンの始まりと、候補を見つけたあとの再送で共通の会話の情報。
type TalkedSession struct {
	TalkedCandidates
	Host       string `json:"host"`
	HostSpace  string `json:"hostSpace"`
	ChatThread string `json:"chatThread,omitempty"`
}

// TalkedRequest はターンの始まりの知らせ。候補だけを送る場合も同じ型で読める。
type TalkedRequest struct {
	TalkedSession
	Woken         bool          `json:"woken"` // 裏の知らせで始まったターン
	Prompt        string        `json:"prompt"`
	Replaces      string        `json:"replaces,omitempty"` // 置き換えられた前の会話のセッション id
	RefreshModes  []string      `json:"refreshModes,omitempty"`
	Refreshable   *bool         `json:"refreshable,omitempty"`   // 古い部品との互換用。会話をクリアできるか
	PendingUpdate string        `json:"pendingUpdate,omitempty"` // 古い部品の直し方（reload か restart）
	Installed     *string       `json:"installed,omitempty"`     // 今入っている部品の印
	PartMismatch  *PartMismatch `json:"partMismatch,omitempty"`
	Hooks         *HooksOf      `json:"hooks,omitempty"` // この知らせを送ったフックの持ち主（更新のあとフックを止める AI のプログラムだけが書く。動いたので、止まっている印を下ろす）
}

// HooksOf は、matomezu のフックの持ち主: AI のプログラムの名前（部品の組の名前）と、動いている所の印（process.Space。もう一方の OS の同じ AI のプログラムと取り違えない）
type HooksOf struct {
	Program string `json:"program"`
	Space   string `json:"space"`
}

// UpdateHooksPath は、matomezu のコマンドが、AI のプログラムが更新したフックを承認されるまで止めているか（HooksState）を常駐に知らせる口（POST）
const UpdateHooksPath = "api/update/hooks"

// HooksState は、AI のプログラムが matomezu のフックを、利用者が承認し直すまで止めているか
type HooksState struct {
	HooksOf
	Stopped bool `json:"stopped"`
}

// ContextReport は会話の量やツールの状態を伝える。ContextUse は量、ContextUnknown、または省略。
type ContextReport struct {
	Branch     *TurnBranch     `json:"branch,omitempty"`
	Checks     bool            `json:"checksReplies,omitempty"`
	ContextUse json.RawMessage `json:"contextUse,omitempty"`
	Effort     *string         `json:"effort,omitempty"` // 省略は変更なし、空文字は effort がない
	Event      string          `json:"event,omitempty"`
	Host       string          `json:"host"`
	HostSpace  string          `json:"hostSpace"`
	LastTools  []string        `json:"lastTools,omitempty"`
	SessionID  string          `json:"sessionId"`
	Subagent   bool            `json:"subagent,omitempty"`
	Tool       string          `json:"tool,omitempty"`
	Worktree   *Worktree       `json:"worktree,omitempty"`
}

// ModelReport はセッションのプロセスと、分かればモデルと effort を伝える。
type ModelReport struct {
	Effort    *string `json:"effort,omitempty"`
	Host      string  `json:"host"`
	HostSpace string  `json:"hostSpace"`
	Model     string  `json:"model"`
	SessionID string  `json:"sessionId"`
}

// CompactedRequest はコンパクトの開始（CompactStarting）または完了（省略）の知らせ。
type CompactedRequest struct {
	JoinedMax int    `json:"joinedMax"`
	Phase     string `json:"phase,omitempty"`
	SessionID string `json:"sessionId"`
}

// Offscreen は画面に出ていない会話の一覧。空の配列は該当なし。
type Offscreen struct {
	Host      string   `json:"host"`
	HostSpace string   `json:"hostSpace"`
	Sessions  []string `json:"sessions"`
}

// Clearable は、今会話のクリアができる会話の一覧。空の配列は該当なし。
type Clearable struct {
	Host      string   `json:"host"`
	HostSpace string   `json:"hostSpace"`
	Sessions  []string `json:"sessions"`
}

// WorktreeEdit は編集したファイルと作業中のディレクトリの worktree を伝える。
type WorktreeEdit struct {
	At        *Worktree `json:"at,omitempty"`
	Edit      Worktree  `json:"edit"`
	Host      string    `json:"host"`
	HostSpace string    `json:"hostSpace"`
	SessionID string    `json:"sessionId"`
	Subagent  string    `json:"subagent,omitempty"`
}

// WatchDueRequest は見張りが必要かを尋ねる。Talked は利用者が話しかけたターンの始まり。
type WatchDueRequest struct {
	SessionID string `json:"sessionId"`
	Talked    bool   `json:"talked"`
}

// WorkTitle は会話につける題名。
type WorkTitle struct {
	SessionTitle *string `json:"sessionTitle,omitempty"` // 会話用の名前（空なら書かない。項目が無ければ workTitle と同じ）
	WorkTitle    string  `json:"workTitle"`
}

// RefreshDue はリフレッシュのやり方とクリア後に打つ文。
type RefreshDue struct {
	Mode string `json:"mode"`
	Text string `json:"text"`
}

// ReloadDue は部品を読み直すかどうか。
type ReloadDue struct {
	Reload bool `json:"reload"`
}

// OpenChoiceAsk は、部品が matomezu を開くボタンの様子を訊く頼み。
type OpenChoiceAsk struct {
	SessionID string `json:"sessionId"`
	Press     bool   `json:"press,omitempty"` // 利用者がボタンを押し、部品が内蔵ブラウザのツールを動かし始める
	Done      bool   `json:"done,omitempty"`  // 部品がツールを動かし終えた
	Tools     int    `json:"tools,omitempty"` // Done のとき、部品が動かした内蔵ブラウザのツールの数
}

// OpenChoice は、AI のプログラムの画面に部品が出す、matomezu を開くボタンの様子（OpenChoiceAsk の答え）。
type OpenChoice struct {
	Show      bool              `json:"show"`      // ボタンを出すか（利用者の設定）
	UsualOpen bool              `json:"usualOpen"` // このマシンの、内蔵ブラウザでない窓がつながっているか
	Busy      bool              `json:"busy"`      // その会話の内蔵ブラウザで、今開くと鍵を渡せないツールが動いているか
	Words     map[string]string `json:"words"`     // ボタンと知らせの字（利用者の言語。まだ分からなければ空で、部品は前の字のまま出す）
}

// HookText はコンパクトや引き継ぎの際にフックが渡す文。
type HookText struct {
	Text string `json:"text"`
}

// WorktreeNotice は別の会話の worktree を編集したときの知らせ。
type WorktreeNotice struct {
	Notice string `json:"notice,omitempty"`
}
