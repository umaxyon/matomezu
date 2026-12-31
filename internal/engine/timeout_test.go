package engine

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/plugin"
)

const deckPage = `{"kind":"page","id":"p1","type":"ex8:deck","title":"P","paper":"@matomezu/base:a4","orientation":"portrait","cards":["a"]}`

// linedPage は、格子に置いた形 n 個を、離れた形どうしの線 n 本で結んだ図面のページ
func linedPage(n int) json.RawMessage {
	var items []string
	for i := range n {
		items = append(items, fmt.Sprintf(`{"id":"s%d","x":%d,"y":%d,"item":"@matomezu/shape:shape-rounded","w":64,"h":40,"props":{"caption":"S"}}`, i, 20+(i%10)*110, 20+(i/10)*80))
	}
	for i := range n {
		to := (i*7 + 13) % n
		if to == i {
			to = (i + 1) % n
		}
		items = append(items, fmt.Sprintf(`{"id":"l%d","item":"@matomezu/line:connector-line","from":"s%d","to":"s%d","props":{"route":"elbow"}}`, i, i, to))
	}
	return json.RawMessage(`{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[` + strings.Join(items, ",") + `]}`)
}

func lookOf(e *Engine, page json.RawMessage) (json.RawMessage, error) {
	return e.AIPageLook(page, json.RawMessage(`{}`), nil, PageWhere{}, PartPage)
}

// 描いた位置の計算が終わらない追加プラグインがあっても、ページを読む計算は時間切れで打ち切り、そのあとの読みに答える
func TestStopsAPageLookThatDoesNotEnd(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	b, err := plugin.Build("../../test/added-plugins/ex8", e.Modules())
	if err != nil {
		t.Fatal(err)
	}
	stuck := strings.Replace(b.Engine, "paper: false", "paper: false, aiPlaced: function () { while (true) {} }", 1)
	if stuck == b.Engine {
		t.Fatal("ex8 has no presentation to change")
	}
	b.Engine = stuck
	if _, err := e.UseAllForTest([]*plugin.Bundle{b}); err != nil {
		t.Fatal(err)
	}
	e.limit = 300 * time.Millisecond
	if out, err := lookOf(e, json.RawMessage(deckPage)); !errors.Is(err, ErrTimedOut) {
		t.Fatalf("AIPageLook = %s, %v", out, err)
	}
	e.limit = ReadTimeoutSec * time.Second
	if out, err := lookOf(e, linedPage(5)); err != nil || !strings.Contains(string(out), `"placed"`) {
		t.Fatalf("AIPageLook after a timeout = %s, %v", out, err)
	}
}

// 線の多い図の計算を途中で打ち切っても、エンジンの覚えは壊れない（同じ図の次の答えは、新しいエンジンと同じ）
func TestAPageLookStoppedHalfwayLeavesNothingWrong(t *testing.T) {
	t.Parallel()
	e, page := newEngine(t), linedPage(100)
	stops := 0
	for _, limit := range []time.Duration{100, 200, 400} {
		e.limit = limit * time.Millisecond
		if _, err := lookOf(e, page); errors.Is(err, ErrTimedOut) {
			stops++
		} else if err != nil {
			t.Fatal(err)
		}
	}
	if stops == 0 {
		t.Fatal("the page was read before it could be stopped: give it more lines")
	}
	e.limit = ReadTimeoutSec * time.Second
	got, err := lookOf(e, page)
	if err != nil {
		t.Fatal(err)
	}
	want, err := lookOf(newEngine(t), page)
	if err != nil || string(got) != string(want) {
		t.Fatalf("the look after stops differs from a new engine's (%d and %d bytes), %v", len(got), len(want), err)
	}
}

// 入口のコードか、組む途中に読む定義が終わらない追加プラグインは、時間切れとその id で答える。前の組のままで、同じエンジンでそのあとも組めて、確かめられる
func TestStopsAnAssemblyThatDoesNotEnd(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	good, err := plugin.Build("../../test/added-plugins/ex8", e.Modules())
	if err != nil {
		t.Fatal(err)
	}
	for name, code := range map[string]string{
		"the entry file": `while (true) {}`,
		"a definition":   `module.exports.default = { id: "stuck", get items() { while (true) {} } }`,
	} {
		stuck := &plugin.Bundle{Dir: "/plugins/stuck", Manifest: plugin.Manifest{ID: "stuck", Engine: "index.ts"}, Engine: code}
		closures := map[string][]string{"stuck": {}}
		e.limit = 300 * time.Millisecond
		_, err := e.UseFor([]*plugin.Bundle{stuck}, nil, nil, closures)
		var stopped *TimedOutError
		if !errors.Is(err, ErrTimedOut) || !errors.As(err, &stopped) || stopped.Plugin != "stuck" {
			t.Fatalf("%s: UseFor = %v", name, err)
		}
		if len(e.checkedClosures) != 0 {
			t.Errorf("%s: a check that was stopped is remembered as passed", name)
		}
		e.limit = ReadTimeoutSec * time.Second
		if _, err := e.UseFor([]*plugin.Bundle{good}, nil, nil, nil); err != nil {
			t.Fatalf("%s: a good plugin after it: %v", name, err)
		}
		if out, err := lookOf(e, json.RawMessage(deckPage)); err != nil {
			t.Fatalf("%s: AIPageLook after it = %s, %v", name, out, err)
		}
	}
}

// 組んだあとにページを確かめる計算が終わらない追加プラグインも、時間切れとその id で答え、同じエンジンでほかの組を確かめられる
func TestStopsACheckOfTheBooksThatDoesNotEnd(t *testing.T) {
	t.Parallel()
	e := newEngine(t)
	build := func() *plugin.Bundle {
		b, err := plugin.Build("../../test/added-plugins/ex8", e.Modules())
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	stuck := build()
	// 組む途中にも作例のページで holds を呼ぶので、ブックのページ p1 でだけ終わらない
	stuck.Engine = strings.Replace(stuck.Engine, "duplicatesPages: true", "duplicatesPages: true, holds: function (p) { while (p.id === 'p1') {} return true }", 1)
	pages := []json.RawMessage{json.RawMessage(deckPage)}
	folders := []json.RawMessage{json.RawMessage(`{"folderRole":"book","id":"b1","title":"B","lineup":[{"kind":"page","id":"p1"}]}`)}
	if _, err := e.UseAllForTest([]*plugin.Bundle{stuck}); err != nil {
		t.Fatal(err)
	}
	e.limit = 300 * time.Millisecond
	_, err := e.CheckBooks(pages, folders)
	var stopped *TimedOutError
	if !errors.As(err, &stopped) || stopped.Plugin != "ex8" {
		t.Fatalf("CheckBooks = %v", err)
	}
	e.limit = ReadTimeoutSec * time.Second
	if _, err := e.UseAllForTest([]*plugin.Bundle{build()}); err != nil {
		t.Fatal(err)
	}
	if found, err := e.CheckBooks(pages, folders); err != nil || len(found) != 0 {
		t.Fatalf("CheckBooks after it = %v, %v", found, err)
	}
}
