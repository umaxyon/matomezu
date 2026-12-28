package main

// AI ごとのコマンド（matomezu <AI の名前> ...）: matomezu が配る AI のプラグインが呼ぶ入口。プラグインのコマンドを、シェル（sh・cmd・PowerShell）に依らない
// 1 つの行（matomezu codex hook prompt など）にするために、その AI の事情（clients/<AI の名前>）で、AI の種類を問わないコマンド（mcp・watch・talked など）を組み立てる。
// フックは、何があっても 0 で終える（AI の入力を止めない）

import (
	"bytes"
	"io"
	"os"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// selfExecutable は、この matomezu の実行ファイル（渡すコマンドに書く）
func selfExecutable() string {
	if self, err := os.Executable(); err == nil {
		return self
	}
	return "matomezu"
}

// sessionEndsWith は、mcp --session-ends-with の値: たどった AI のプログラムの名前から、その AI の事情（choose）で決める（たどれなければ、空の名前で聞く）
func sessionEndsWith(choose func(name string) string) string {
	_, name := hostProgram()
	return choose(procName(name))
}

// hookHost は、フックが添える AI のプログラムのプロセス id（その AI の事情 send で添えないなら空）
func hookHost(send bool) string {
	if !send {
		return ""
	}
	return hostProcess()
}

// hookPorts は、フックが使う常駐などへの口（テストで差し替える）
type hookPorts struct {
	api        func(path string) hookAPI   // 常駐の POST path を呼ぶ口（立っていなければ nil を返す。呼ぶたびに常駐を確かめるので、要るときに呼ぶ）
	git        gitPorts                    // git を読む口
	permission func() permissionWaiter     // 利用者が画面で許可の問いに答えるのを待つ口（立っていなければ nil を返す）
	notes      func(session string) string // 待つアノテーションの文
	ren        func(dir, name string)      // 作業名を ADE のワークスペースの表示名に書く
	host       func() string               // 常駐に添える AI のプログラムのプロセス id（添えない・分からなければ空）
}

// liveHookPorts は、立っている常駐を使う口（host は、常駐に添える AI のプログラムのプロセス id を引く物）
func liveHookPorts(host func() string) hookPorts {
	return hookPorts{
		api: runningAPI, git: liveGit(), permission: permissionAPI, ren: renameAdeWorkspace, host: host,
		notes: func(session string) string {
			var b bytes.Buffer
			writeAnnotations(&b, session)
			return b.String()
		},
	}
}

// runPorts は、フックが中で動いている matomezu run への口（テストで差し替える。中でなければ、知らせても頼んでも何もせず、できる事は無い）
type runPorts struct {
	notify    func(event, session, turn string) // フックの出来事を知らせる（turn はターンの id。無い AI は空）
	away      func() bool                       // 利用者が端末の前にいないと分かるか
	pending   func() bool                       // 会話のクリアかコンパクトの頼みを待っているか
	refresh   func() []string                   // できるリフレッシュリクエストのやり方
	clearThen func(session, text string)        // 会話のクリアをしてから text を打つよう頼む
	compact   func(session string)              // 会話のコンパクトを頼む
}

// liveRunPorts は、matomezu run を使う口（run は場所、asked はできる事と待つ頼みも訊いた物。clear と compact は、AI のプログラムに打つコマンド）
func liveRunPorts(run, asked func() runPlace, clear ptyrun.Clear, compact ptyrun.Compact) runPorts {
	return runPorts{
		notify:    func(event, session, turn string) { run().notify(event, session, turn) },
		away:      func() bool { return run().away() },
		pending:   func() bool { return asked().pending },
		refresh:   func() []string { return asked().refreshModes() },
		clearThen: func(session, text string) { run().typeAfterClear(session, clear, text) },
		compact:   func(session string) { run().typeCompact(session, compact) },
	}
}

// runHookHost は、フックが常駐に添える AI のプログラムのプロセス id: matomezu run の中なら、それが動かしている物（たどれたとき）、外なら hookHost(send)
func runHookHost(run runPlace, send bool) string {
	if run.host != "" {
		return run.host
	}
	return hookHost(send)
}

// promptClient は、話しかけのフックの、AI のプログラムごとの事情（無い物はゼロ値）
type promptClient struct {
	renameSession func(session, name string)
	titled        bool // 答えに会話の題名 sessionTitle を書くか
	// woken は、フックが --woken を渡せない AI のプログラムが、裏の知らせで始まったターンを入力から見分ける物（渡せるなら nil）
	woken func(prompt string) bool
	// thread は、AI のプログラムのプロセス id とセッション id からチャットスレッドの id を読む物（読めない AI のプログラムは nil）
	thread func(host, session string) string
	// refresh は、AI のプログラムの部品ができると名乗った、リフレッシュリクエストのやり方（aiwire.RefreshClear・RefreshCompact。できなければ空）
	refresh []string
	// update は、会話が読み込んだプラグインが今入っている物より古いかの知らせ（その AI の事情で比べる。比べない AI は空）
	update updateReport
	// mismatch は、部品が、それを動かすこの matomezu より新しい事（partCall.newerPart。新しくない・分からないなら nil）
	mismatch *aiwire.PartMismatch
	// joinedMax は、フックが AI に渡せる、参加を伝える文の字数の上限（その AI の事情。0 は上限なし）
	joinedMax int
	// seen は、フックの入力を読んだすぐあとに呼ぶ物（matomezu run に知らせるなど。要らなければ nil）
	seen func(hook hookInput)
}

// prompt は、話しかけのフック hook: 待つアノテーションの文を添えて、ターンの始まりを常駐に知らせ、フックの答えを out に出す（c は AI のプログラムごとの事情）。
// サブエージェントの中のフックなら何もしない（ここで渡す文は親の会話に宛てた物で、1 度しか渡らない）
func (p hookPorts) prompt(out io.Writer, hook hookInput, c promptClient) {
	if hook.AgentID != "" {
		return
	}
	if c.seen != nil {
		c.seen(hook)
	}
	notes := p.notes(hook.SessionID)
	hook.Host = p.host()
	hook.Titled = c.titled
	hook.RenameSession = c.renameSession
	hook.Woken = hook.Woken || (c.woken != nil && c.woken(hook.Prompt))
	hook.Rename = p.ren
	hook.Thread = c.thread
	hook.RefreshModes = c.refresh
	hook.Update = c.update
	hook.PartMismatch = c.mismatch
	hook.JoinedMax = c.joinedMax
	talked(out, hook, notes, formatHook, p.api(aiwire.TalkedPath))
}

// workTitle は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書く（何も出さない。hook はフックの入力）
func (p hookPorts) workTitle(hook hookInput) {
	hook.Rename = p.ren
	workTitle(hook, p.api(aiwire.WorkTitlePath))
}
