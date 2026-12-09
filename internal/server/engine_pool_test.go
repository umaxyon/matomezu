package server

import (
	"slices"
	"sync"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// testEngines は、テストが使い終えたエンジンの溜め置き。engine.New は重い（engine.js を動かす）ので、テストどうしで使い回す
var testEngines struct {
	mu   sync.Mutex
	idle []*engine.Engine
}

// testEngine は、溜め置きから出したエンジン（無ければ作る）。テストの終わりに、組をビルトインプラグインだけに戻して返す。
// 追加プラグインのコードを動かしたエンジンは、何が残るか分からないので返さない。
// 別のテストの書庫の、同じ id の物が 1 つのエンジンを通るので、engine.js に id を鍵にしたメモがあるとテストだけが壊れる。
// ほかの cleanup より先に呼ぶ（t.Cleanup は逆順に走るので、Hub の片付けのあとに返る）
func testEngine(t *testing.T) *engine.Engine {
	t.Helper()
	testEngines.mu.Lock()
	var e *engine.Engine
	if n := len(testEngines.idle); n > 0 {
		e = testEngines.idle[n-1]
		testEngines.idle = testEngines.idle[:n-1]
	}
	testEngines.mu.Unlock()
	if e == nil {
		var err error
		if e, err = engine.New(); err != nil {
			t.Fatal(err)
		}
	}
	cleanup(t, func() {
		if e.RanAddedForTest() {
			return
		}
		if _, err := e.UseFor(nil, nil, nil, nil); err != nil {
			return
		}
		testEngines.mu.Lock()
		testEngines.idle = append(testEngines.idle, e)
		testEngines.mu.Unlock()
	})
	return e
}

// 追加プラグインのコードを動かしたエンジンは、溜め置きへ返さない（返せば、そのコードが残した物がほかのテストに漏れる）
func TestAnEngineThatRanAnAddedPluginIsNotReused(t *testing.T) {
	t.Parallel()
	var used *engine.Engine
	t.Run("ran", func(t *testing.T) {
		used = testEngine(t)
		b, err := plugin.Build("../../test/added-plugins/ex2", used.Modules())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := used.UseFor([]*plugin.Bundle{b}, nil, nil, nil); err != nil {
			t.Fatal(err)
		}
	})
	if !used.RanAddedForTest() {
		t.Fatal("the engine does not tell it ran ex2")
	}
	testEngines.mu.Lock()
	defer testEngines.mu.Unlock()
	if slices.Contains(testEngines.idle, used) {
		t.Fatal("the engine that ran ex2 went back to the pool")
	}
}
