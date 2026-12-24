package server

import (
	"flag"
	"os"
	"runtime"
	"runtime/debug"
	"strconv"
	"testing"
)

// parallelTests は、-parallel を渡さないときに並べるテストの数（テストはどれもエンジンを持つので、コアの数だけ並べずに抑える）
const parallelTests = 4

// テストのプロセスが、GC を急がせ始めるメモリの量
const gcMemoryLimit = 4 << 30

// TestMain は、-parallel を渡さないときに、並べるテストの数を parallelTests にする（既定の GOMAXPROCS より少ないときだけ）
func TestMain(m *testing.M) {
	flag.Parse()
	given := false
	flag.Visit(func(f *flag.Flag) { given = given || f.Name == "test.parallel" })
	if !given {
		if err := flag.Set("test.parallel", strconv.Itoa(min(parallelTests, runtime.GOMAXPROCS(0)))); err != nil {
			panic(err)
		}
	}
	// 1 つのテストが作ってすぐ捨てる物（エンジンの組み直し）が多く、GC が CPU の 4 割を使うので、回数を減らす。
	// その分のメモリは gcMemoryLimit までにする（近づけば GC が増える。超えても止まらない）
	if os.Getenv("GOGC") == "" {
		debug.SetGCPercent(200)
	}
	if os.Getenv("GOMEMLIMIT") == "" {
		debug.SetMemoryLimit(gcMemoryLimit)
	}
	os.Exit(m.Run())
}
