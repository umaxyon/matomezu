package main

import (
	"sync"
	"time"
)

// exeReplaced は、このプロセスの本体が、起動したあとに入れ替わったかを見る物（動いているプロセスは古い本体のまま動き続ける）
func exeReplaced() func() bool {
	return replacedSince(startedExecutable())
}

// replacedSince は、起動したときの本体 exe が、今入っている本体と別のファイルになったかを見る物（watch と同じ比べ方。なったと見たら、そのあとも真）
func replacedSince(exe executable) func() bool {
	return stayTrue(func() bool {
		_, ok := exe.replacedBy(installedExecutable(exe.path))
		return ok
	})
}

// stayTrue は、check を見て、一度真になったら、そのあとは見ずに真を返す物（見る間は、ほかの呼び出しを待たせる）
func stayTrue(check func() bool) func() bool {
	var mu sync.Mutex
	got := false
	return func() bool {
		mu.Lock()
		defer mu.Unlock()
		if !got {
			got = check()
		}
		return got
	}
}

// runAskGap は、MCP が matomezu run に本体が入れ替わったかを訊き直す、いちばん短い間（呼び出しのたびに訊かないように）
const runAskGap = 30 * time.Second

// mcpExeReplaced は、MCP を動かす本体か、MCP が中で動いている matomezu run の本体（socket。中でなければ空）が、起動したあとに入れ替わったかを見る物
func mcpExeReplaced(socket string) func() bool {
	return replacedOrRun(exeReplaced(), socket, func(s string) bool { return runHello(s).Replaced }, time.Now)
}

// replacedOrRun は、自分の本体 self が入れ替わったか、でなければ matomezu run（socket。空なら訊かない）に ask で訊いた答え。
// run には runAskGap ごとにだけ訊き（run が答えないと、訊く 1 度は答えの上限まで待ち、その間ほかの呼び出しも待つ）、入れ替わったと答えたら、そのあとは訊かずに真
func replacedOrRun(self func() bool, socket string, ask func(socket string) bool, now func() time.Time) func() bool {
	var asked time.Time
	run := stayTrue(func() bool {
		if t := now(); asked.IsZero() || t.Sub(asked) >= runAskGap {
			asked = t
			return ask(socket)
		}
		return false
	})
	return func() bool {
		if self() {
			return true
		}
		return socket != "" && run()
	}
}
