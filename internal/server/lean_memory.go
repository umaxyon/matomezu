package server

// 常駐が立ち上がる間と、プロジェクトのエクスポートとインポートの間、メモリを控えめに使う

import (
	"runtime/debug"
	"sync"
)

// leanGCPercent は、常駐が立ち上がる間と、アーカイブを書き出す間と、確かめて入れる間の GC の割合。どれも、データの全部をエンジンに通すので、
// 捨てた物を早く片付けて、小さなマシンのメモリにも収める
const leanGCPercent = 50

// leanGC は、割合を下げている頼みの数 n と、下げる前の割合 was（GC の割合はプロセスに 1 つ）
var leanGC struct {
	mu  sync.Mutex
	n   int
	was int
}

// LeanMemory は、GC の割合を leanGCPercent に下げ、戻す関数（2 度目からは何もしない）を返す（もっと下げてあるか、GC を止めてある常駐では変えない）
func LeanMemory() (restore func()) {
	leanGC.mu.Lock()
	defer leanGC.mu.Unlock()
	if leanGC.n++; leanGC.n == 1 {
		if leanGC.was = debug.SetGCPercent(leanGCPercent); leanGC.was < leanGCPercent {
			debug.SetGCPercent(leanGC.was)
		}
	}
	return sync.OnceFunc(func() {
		leanGC.mu.Lock()
		defer leanGC.mu.Unlock()
		if leanGC.n--; leanGC.n == 0 {
			debug.SetGCPercent(leanGC.was)
		}
	})
}
