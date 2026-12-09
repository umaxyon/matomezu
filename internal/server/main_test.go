package server

import (
	"flag"
	"os"
	"runtime"
	"strconv"
	"testing"
)

// parallelTests は、-parallel を渡さないときに並べるテストの数（テストはどれもエンジンを持つので、コアの数だけ並べずに抑える）
const parallelTests = 8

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
	os.Exit(m.Run())
}
