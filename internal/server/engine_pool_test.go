package server

import (
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// testEngines は、テストが使い終えたエンジンの溜め置き。engine.New は重い（engine.js を動かす）ので、テストどうしで使い回す
var testEngines enginePool

type enginePool struct {
	mu   sync.Mutex
	idle []*engine.Engine
}

func (p *enginePool) take() *engine.Engine {
	p.mu.Lock()
	defer p.mu.Unlock()
	n := len(p.idle)
	if n == 0 {
		return nil
	}
	e := p.idle[n-1]
	p.idle[n-1] = nil // 追加プラグインを動かして戻らない物を、配列が掴み続けないようにする
	p.idle = p.idle[:n-1]
	return e
}

// 複数の常駐を立てるテストが重なっても、並べるテストの数を超えた分まで残さない
func (p *enginePool) put(e *engine.Engine) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.idle) < parallelTests {
		p.idle = append(p.idle, e)
	}
}

func TestEnginePoolLimitsIdleEnginesAndReleasesTakenOnes(t *testing.T) {
	t.Parallel()
	var pool enginePool
	for range parallelTests + 1 {
		pool.put(new(engine.Engine))
	}
	if len(pool.idle) != parallelTests {
		t.Fatalf("idle engines = %d, want %d", len(pool.idle), parallelTests)
	}
	slots := pool.idle
	for i := range slots {
		if pool.take() == nil {
			t.Fatalf("pool empty after taking %d engines", i)
		}
	}
	if pool.take() != nil {
		t.Fatal("empty pool returned an engine")
	}
	for _, e := range slots {
		if e != nil {
			t.Fatal("pool still holds a taken engine")
		}
	}
}

// testEngine は、溜め置きから出したエンジン（無ければ作る）。テストの終わりに、組をビルトインプラグインだけに戻して返す。
// 追加プラグインのコードを動かしたエンジンは、何が残るか分からないので返さない。
// 別のテストの書庫の、同じ id の物が 1 つのエンジンを通るので、engine.js に id を鍵にしたメモがあるとテストだけが壊れる。
// ほかの cleanup より先に呼ぶ（t.Cleanup は逆順に走るので、Hub の片付けのあとに返る）
func testEngine(t *testing.T) *engine.Engine {
	t.Helper()
	e := testEngines.take()
	if e == nil {
		var err error
		if e, err = engine.New(); err != nil {
			t.Fatal(err)
		}
	}
	// ほかのテストと並んで遅いだけの計算を、終わらないと見て打ち切らない
	e.SetLimitForTest(5 * time.Minute)
	cleanup(t, func() {
		if e.RanAddedForTest() {
			return
		}
		if _, err := e.UseFor(nil, nil, nil, nil); err != nil {
			return
		}
		testEngines.put(e)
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
