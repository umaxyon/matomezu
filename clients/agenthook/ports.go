package agenthook

// フックが常駐・ADE・git・matomezu run に触る口（cmd/matomezu が本物を渡し、テストで差し替える）

import (
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Ports は、フックが使う常駐などへの口（テストで差し替える）
type Ports struct {
	API             func(path string) API       // 常駐の POST path を呼ぶ口（立っていなければ nil を返す。呼ぶたびに常駐を確かめるので、要るときに呼ぶ）
	Git             GitPorts                    // git を読む口
	Permission      func() PermissionWaiter     // 利用者が画面で許可の問いに答えるのを待つ口（立っていなければ nil を返す）
	Annotations     func(session string) string // 待つアノテーションの文
	RenameWorkspace func(dir, name string)      // 作業名を ADE のワークスペースの表示名に書く（dir は AI のセッションのフォルダ。nil なら書かない）
	RenameSession   func(session, name string)  // 会話に作業名を付ける（フックの答えで名前を変えられない AI のプログラムだけ。nil なら付けない）
	Host            func() string               // 常駐に添える AI のプログラムのプロセス id（添えない・分からなければ空）
}

// GitPorts は、フックが作業フォルダと、編集するファイルのフォルダの git を読む口（テストで差し替える）
type GitPorts struct {
	BranchOnly func(dir string) (aiwire.TurnBranch, bool) // ブランチだけ
	Worktree   func(dir string) (aiwire.Worktree, bool)   // worktree の値
}

// RunPorts は、フックが中で動いている matomezu run への口（テストで差し替える。中でなければ、知らせても頼んでも何もせず、できる事は無い）
type RunPorts struct {
	Notify       func(event, session, turn string) // フックの出来事を知らせる（turn はターンの id。無い AI は空）
	Away         func() bool                       // 利用者が端末の前にいないと分かるか
	Pending      func() bool                       // 会話のクリアかコンパクトの頼みを待っているか
	RefreshModes func() []string                   // できるリフレッシュリクエストのやり方
	ClearThen    func(session, text string)        // 会話のクリアをしてから text を打つよう頼む
	Compact      func(session string)              // 会話のコンパクトを頼む
}

// RunRefresh は、会話 session の AI が受けたリフレッシュリクエスト due を、matomezu run にそのやり方で頼む（受けていなければ何もしない）
func (r RunPorts) RunRefresh(session string, due aiwire.RefreshDue) {
	switch due.Mode {
	case aiwire.RefreshClear:
		r.ClearThen(session, due.Text)
	case aiwire.RefreshCompact:
		r.Compact(session)
	}
}
