package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 描いた位置の計算が終わらない追加プラグインのページも、AI は read_page で中身・版・アノテーションを読め（描いた結果は無く、timedOut が付く）、
// 常駐はそのあともほかの操作に答える（本当の秒数を待つ）
func TestAIReadsAPageWhoseDrawnResultsDoNotEnd(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	hub := hubOf(s)
	stuck := copyDir(t, "../../test/added-plugins/ex8", func(name, text string) string {
		return strings.Replace(text, `definePresentation({ id: "cards", paper: false })`, `definePresentation({ id: "cards", paper: false, aiPlaced: () => { while (true) {} } } as never)`, 1)
	})
	if _, err := hub.addFromDir(stuck); err != nil {
		t.Fatal(err)
	}
	if err := hub.enablePluginsForTest([]string{"ex8"}); err != nil {
		t.Fatal(err)
	}
	const deck = `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"ex8:deck","title":"P","paper":"@matomezu/base:a4","orientation":"portrait","cards":["apple"]}]}`
	if code, got := send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+deck+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, got)
	}
	ai := writerAI(t, s.URL)
	code, got := send(t, "GET", s.URL+"/api/ai/pages/p1", "", ai)
	var read map[string]json.RawMessage
	if err := json.Unmarshal([]byte(got), &read); code != 200 || err != nil {
		t.Fatalf("read_page = %d %s, %v", code, got, err)
	}
	if string(read["timedOut"]) != fmt.Sprintf(`{"seconds":%d}`, engine.ReadTimeoutSec) || !strings.Contains(string(read["page"]), `"apple"`) || string(read["version"]) != "1" || string(read["annotations"]) != "[]" {
		t.Fatalf("read_page = %s", got)
	}
	for _, drawn := range []string{"placed", "truncated", "brokenWords", "overlaps", "colors", "drawnProps"} {
		if _, has := read[drawn]; has {
			t.Fatalf("read_page answers %s after a timeout: %s", drawn, got)
		}
	}
	if code, got := send(t, "GET", s.URL+"/api/ai/pages/p1?outline=1", "", ai); code != 200 || strings.Contains(got, "timedOut") {
		t.Fatalf("the next read = %d %s", code, got)
	}
}

// ページの大きさを数えるとき、1 度打ち切られたら、残りのページは計算しない。ほかの失敗なら、次のページも計算する
func TestPageSizesStopAskingAfterATimeout(t *testing.T) {
	t.Parallel()
	plain := func(page json.RawMessage) int { return len(page) }
	for _, c := range []struct {
		err  error
		want int
	}{{fmt.Errorf("engine: %w", engine.ErrTimedOut), 1}, {errors.New("engine: broken"), 3}} {
		asked := 0
		size := sizesUntilTimeout(func(json.RawMessage) (json.RawMessage, error) { asked++; return nil, c.err }, plain)
		for range 3 {
			if got := size(json.RawMessage(`{}`)); got != 2 {
				t.Fatalf("size = %d", got)
			}
		}
		if asked != c.want {
			t.Fatalf("%v: asked %d times, want %d", c.err, asked, c.want)
		}
	}
}

// 打ち切った読みは断り（timed-out）で、ほかの失敗は matomezu の側の失敗で答える
func TestAStoppedReadIsRefused(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	readFailed(w, fmt.Errorf("engine: %w", engine.ErrTimedOut))
	if w.Code != http.StatusGatewayTimeout || !strings.HasPrefix(w.Body.String(), "timed-out: ") {
		t.Fatalf("a stopped read = %d %s", w.Code, w.Body)
	}
	w = httptest.NewRecorder()
	readFailed(w, errors.New("engine: broken"))
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("a failed read = %d", w.Code)
	}
}
