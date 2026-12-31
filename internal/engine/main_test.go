package engine

import (
	"flag"
	"os"
	"runtime"
	"runtime/debug"
	"strconv"
	"testing"
)

// parallelTests は、-parallel を渡さないときに並べるテストの数（テストはどれもエンジンを作るので、コアの数だけ並べずに抑える）
const parallelTests = 4

// gcMemoryLimit は、テストのプロセスが GC を急がせ始めるメモリの量（止める上限ではない）。
// internal/server のテストと同時に流れるので、その分（internal/server の main_test.go）と合わせて、scripts が掛ける上限に収まる量にする
const gcMemoryLimit = 5 << 29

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
	if os.Getenv("GOMEMLIMIT") == "" {
		debug.SetMemoryLimit(gcMemoryLimit)
	}
	os.Exit(m.Run())
}
