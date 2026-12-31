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
