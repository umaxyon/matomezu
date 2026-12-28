package agenthook

// フックが常駐・ADE・git・matomezu run に触る口（cmd/matomezu が本物を渡し、テストで差し替える）と、それを使う、AI の種類を問わないフック

import (
	"io"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Ports は、フックが使う常駐などへの口（テストで差し替える）
type Ports struct {
	API        func(path string) API       // 常駐の POST path を呼ぶ口（立っていなければ nil を返す。呼ぶたびに常駐を確かめるので、要るときに呼ぶ）
	Git        GitPorts                    // git を読む口
	Permission func() PermissionWaiter     // 利用者が画面で許可の問いに答えるのを待つ口（立っていなければ nil を返す）
	Notes      func(session string) string // 待つアノテーションの文
	Rename     func(dir, name string)      // 作業名を ADE のワークスペースの表示名に書く
	Host       func() string               // 常駐に添える AI のプログラムのプロセス id（添えない・分からなければ空）
}

// GitPorts は、フックが作業フォルダと、編集するファイルのフォルダの git を読む口（テストで差し替える）
type GitPorts struct {
	BranchOnly func(dir string) (aiwire.TurnBranch, bool) // ブランチだけ
	Worktree   func(dir string) (aiwire.Worktree, bool)   // worktree の値
}

// RunPorts は、フックが中で動いている matomezu run への口（テストで差し替える。中でなければ、知らせても頼んでも何もせず、できる事は無い）
type RunPorts struct {
	Notify    func(event, session, turn string) // フックの出来事を知らせる（turn はターンの id。無い AI は空）
	Away      func() bool                       // 利用者が端末の前にいないと分かるか
	Pending   func() bool                       // 会話のクリアかコンパクトの頼みを待っているか
	Refresh   func() []string                   // できるリフレッシュリクエストのやり方
	ClearThen func(session, text string)        // 会話のクリアをしてから text を打つよう頼む
	Compact   func(session string)              // 会話のコンパクトを頼む
}

// PromptClient は、話しかけのフックの、AI のプログラムごとの事情（無い物はゼロ値）
type PromptClient struct {
	RenameSession func(session, name string)
	Titled        bool // 答えに会話の題名 sessionTitle を書くか
	// Woken は、フックが --woken を渡せない AI のプログラムが、裏の知らせで始まったターンを入力から見分ける物（渡せるなら nil）
	Woken func(prompt string) bool
	// Thread は、AI のプログラムのプロセス id とセッション id からチャットスレッドの id を読む物（読めない AI のプログラムは nil）
	Thread func(host, session string) string
	// Refresh は、AI のプログラムの部品ができると名乗った、リフレッシュリクエストのやり方（aiwire.RefreshClear・RefreshCompact。できなければ空）
	Refresh []string
	// Update は、会話が読み込んだプラグインが今入っている物より古いかの知らせ（その AI の事情で比べる。比べない AI は空）
	Update UpdateReport
	// Mismatch は、部品が、それを動かすこの matomezu より新しい事（新しくない・分からないなら nil）
	Mismatch *aiwire.PartMismatch
	// JoinedMax は、フックが AI に渡せる、参加を伝える文の字数の上限（その AI の事情。0 は上限なし）
	JoinedMax int
	// Seen は、フックの入力を読んだすぐあとに呼ぶ物（matomezu run に知らせるなど。要らなければ nil）
	Seen func(hook Input)
}

// Prompt は、話しかけのフック hook: 待つアノテーションの文を添えて、ターンの始まりを常駐に知らせ、フックの答えを out に出す（c は AI のプログラムごとの事情）。
// サブエージェントの中のフックなら何もしない（ここで渡す文は親の会話に宛てた物で、1 度しか渡らない）
func (p Ports) Prompt(out io.Writer, hook Input, c PromptClient) {
	if hook.AgentID != "" {
		return
	}
	if c.Seen != nil {
		c.Seen(hook)
	}
	notes := p.Notes(hook.SessionID)
	hook.Host = p.Host()
	hook.Titled = c.Titled
	hook.RenameSession = c.RenameSession
	hook.Woken = hook.Woken || (c.Woken != nil && c.Woken(hook.Prompt))
	hook.Rename = p.Rename
	hook.Thread = c.Thread
	hook.RefreshModes = c.Refresh
	hook.Update = c.Update
	hook.PartMismatch = c.Mismatch
	hook.JoinedMax = c.JoinedMax
	Talked(out, hook, notes, FormatHook, p.API(aiwire.TalkedPath))
}

// WorkTitle は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書く（何も出さない。hook はフックの入力）
func (p Ports) WorkTitle(hook Input) {
	hook.Rename = p.Rename
	WorkTitle(hook, p.API(aiwire.WorkTitlePath))
}
