package server

// プロジェクトのエクスポートとインポートの間、メモリを控えめに使う

import (
	"runtime/debug"
	"sync"
)

// leanGCPercent は、アーカイブを書き出す間と、確かめて入れる間の GC の割合。小さなマシンでも、立ち上がるのに要るメモリの中で済むようにする
const leanGCPercent = 50

// leanGC は、割合を下げている頼みの数 n と、下げる前の割合 was（GC の割合はプロセスに 1 つ）
var leanGC struct {
	mu  sync.Mutex
	n   int
	was int
}

// leanMemory は、GC の割合を leanGCPercent に下げ、戻す関数を返す（もっと下げてあるか、GC を止めてある常駐では変えない）
func leanMemory() (restore func()) {
	leanGC.mu.Lock()
	defer leanGC.mu.Unlock()
	if leanGC.n++; leanGC.n == 1 {
		if leanGC.was = debug.SetGCPercent(leanGCPercent); leanGC.was < leanGCPercent {
			debug.SetGCPercent(leanGC.was)
		}
	}
	return func() {
		leanGC.mu.Lock()
		defer leanGC.mu.Unlock()
		if leanGC.n--; leanGC.n == 0 {
			debug.SetGCPercent(leanGC.was)
		}
	}
}
