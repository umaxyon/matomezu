package main

// AI ごとのコマンド（matomezu <AI の名前> ...）: matomezu が配る AI のプラグインが呼ぶ入口。プラグインのコマンドを、シェル（sh・cmd・PowerShell）に依らない
// 1 つの行（matomezu codex hook prompt など）にするために、その AI の事情（clients/<AI の名前>）で、AI の種類を問わないコマンド（mcp・watch・talked など）を組み立てる。
// フックは、何があっても 0 で終える（AI の入力を止めない）

import (
	"bytes"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// devPort は、利用者がポートを選んでいない開発の保管庫（.dev-home）の常駐が待つポート
const devPort = 5300

// devServerFlags は、開発の常駐を使うとき（リポジトリの根 root）の常駐の立て方: 開発の画面を配る web/dist（あれば）
func devServerFlags(root string) serverFlags {
	var f serverFlags
	if info, err := os.Stat(filepath.Join(root, "web", "dist")); err == nil && info.IsDir() {
		f.Web = filepath.Join(root, "web", "dist")
	}
	return f
}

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

// promptClient は、話しかけのフックの、AI のプログラムごとの事情（無い物はゼロ値）
type promptClient struct {
	renameSession func(session, name string)
	host          string // AI のプログラムのプロセス id（分からなければ空）
	titled        bool   // 答えに会話の題名 sessionTitle を書くか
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

// hookPrompt は、話しかけのフック: 待つアノテーションの文を添えて、ターンの始まりを常駐に知らせ、フックの答えを出す（c は AI のプログラムごとの事情）。
// サブエージェントの中のフックなら何もしない（ここで渡す文は親の会話に宛てた物で、1 度しか渡らない）
func hookPrompt(c promptClient) {
	hook := stdinHook()
	if hook.AgentID != "" {
		return
	}
	if c.seen != nil {
		c.seen(hook)
	}
	var notes bytes.Buffer
	writeAnnotations(&notes, hook.SessionID)
	hook.Host = c.host
	hook.Titled = c.titled
	hook.RenameSession = c.renameSession
	hook.Woken = hook.Woken || (c.woken != nil && c.woken(hook.Prompt))
	hook.Rename = renameAdeWorkspace
	hook.Thread = c.thread
	hook.RefreshModes = c.refresh
	hook.Update = c.update
	hook.PartMismatch = c.mismatch
	hook.JoinedMax = c.joinedMax
	talked(os.Stdout, hook, notes.String(), formatHook, runningAPI(aiwire.TalkedPath))
}

// hookStop は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書く（何も出さない。hook はフックの入力）
func hookStop(hook hookInput) {
	hook.Rename = renameAdeWorkspace
	workTitle(hook, runningAPI(aiwire.WorkTitlePath))
}

// hookModel は、モデルのフック: セッションのモデルを常駐に知らせる（hook はフックの入力。Host は AI のプログラムのプロセス id、分からなければ空）
func hookModel(hook hookInput) {
	sendModel(hook, runningAPI(aiwire.ModelPath))
}
