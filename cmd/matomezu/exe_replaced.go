package main

import (
	"sync"
	"time"
)

// exeReplaced は、このプロセスの本体が、起動したあとに入れ替わったかを見る物（watch と同じく、今入っている本体と、起動したときのファイルを比べる。
// 入れ替わったと見たら、そのあとも真。動いているプロセスは古い本体のまま動き続ける）
func exeReplaced() func() bool {
	return replacedSince(startedExecutable())
}

// replacedSince は、起動したときの本体 exe が、今入っている本体と別のファイルになったかを見る物（なったと見たら、そのあとも真）
func replacedSince(exe executable) func() bool {
	var mu sync.Mutex
	replaced := false
	return func() bool {
		mu.Lock()
		defer mu.Unlock()
		if !replaced {
			_, replaced = exe.replacedBy(installedExecutable(exe.path))
		}
		return replaced
	}
}

// runAskGap は、MCP が matomezu run に本体が入れ替わったかを訊き直す、いちばん短い間（呼び出しのたびに訊かないように）
const runAskGap = 30 * time.Second

// mcpExeReplaced は、MCP を動かす本体か、MCP が中で動いている matomezu run の本体（socket。中でなければ空）が、起動したあとに入れ替わったかを見る物。
// run には runAskGap ごとにだけ訊き、入れ替わったと答えたら、そのあとも真
func mcpExeReplaced(socket string) func() bool {
	self := exeReplaced()
	var mu sync.Mutex
	runReplaced := false
	var asked time.Time
	return func() bool {
		if self() {
			return true
		}
		if socket == "" {
			return false
		}
		mu.Lock()
		defer mu.Unlock()
		if !runReplaced && time.Since(asked) >= runAskGap {
			asked = time.Now()
			runReplaced = runHello(socket).Replaced
		}
		return runReplaced
	}
}
