package main

// AI ごとのコマンド（matomezu <AI の名前> ...）: matomezu が配る AI のプラグインが呼ぶ入口。プラグインのコマンドを、シェル（sh・cmd・PowerShell）に依らない
// 1 つの行（matomezu codex hook prompt など）にするために、その AI の事情（clients/<AI の名前>）で、AI の種類を問わないコマンド（mcp・watch・talked など）を組み立てる。
// フックは、何があっても 0 で終える（AI の入力を止めない）

import (
	"bytes"
	"os"

	"github.com/umaxyon/matomezu/clients/agenthook"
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

// serverPorts は、立っている常駐と git だけを使う口（作業名は付けない）
func serverPorts() agenthook.Ports {
	return agenthook.Ports{API: runningAPI, Git: liveGit()}
}

// liveHookPorts は、立っている常駐を使う口（host は、常駐に添える AI のプログラムのプロセス id を引く物。添えないなら nil）
func liveHookPorts(host func() string) agenthook.Ports {
	if host == nil {
		host = func() string { return "" }
	}
	return agenthook.Ports{
		API: runningAPI, Git: liveGit(), Permission: permissionAPI, RenameWorkspace: renameAdeWorkspace, Host: host,
		Annotations: func(session string) string {
			var b bytes.Buffer
			writeAnnotations(&b, session)
			return b.String()
		},
	}
}

// liveRunPorts は、matomezu run を使う口（run は場所、asked はできる事と待つ頼みも訊いた物。clear と compact は、AI のプログラムに打つコマンド）
func liveRunPorts(run, asked func() runPlace, clear ptyrun.Clear, compact ptyrun.Compact) agenthook.RunPorts {
	return agenthook.RunPorts{
		Notify:       func(event, session, turn string) { run().notify(event, session, turn) },
		Away:         func() bool { return run().away() },
		Pending:      func() bool { return asked().pending },
		RefreshModes: func() []string { return asked().refreshModes() },
		ClearThen:    func(session, text string) { run().typeAfterClear(session, clear, text) },
		Compact:      func(session string) { run().typeCompact(session, compact) },
	}
}

// runHookHost は、フックが常駐に添える AI のプログラムのプロセス id: matomezu run の中なら、それが動かしている物（会話を 1 つずつしか持たない。たどれたとき）、外なら hookHost(send)
func runHookHost(run runPlace, send bool) string {
	if run.host != "" {
		return run.host
	}
	return hookHost(send)
}
