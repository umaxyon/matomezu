package server

import (
	"encoding/json"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// 目次は、並びに直に入るページと、バインダの中のページを、並びの順にたどる（空のバインダは何も足さない）
func TestWalksTheLineupWithBinders(t *testing.T) {
	t.Parallel()
	const book = `{"id":"b1","title":"T","lineup":[` +
		`{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"図"},` +
		`{"kind":"binder","id":"f1","title":"スライド","pageType":"@matomezu/slide-page:slide","lineup":[` +
		`{"kind":"page","id":"s1","type":"@matomezu/slide-page:slide","title":"1"},` +
		`{"kind":"page","id":"s2","type":"@matomezu/slide-page:slide","title":"2"}]},` +
		`{"kind":"binder","id":"f2","title":"空","pageType":"@matomezu/slide-page:slide","lineup":[]}]}`
	var ids []string
	for _, p := range pagesOfBook(json.RawMessage(book)) {
		var head struct{ ID string }
		_ = json.Unmarshal(p, &head)
		ids = append(ids, head.ID)
	}
	if strings.Join(ids, ",") != "p1,s1,s2" {
		t.Fatalf("pages = %v", ids)
	}
	outlined := string(outlineBook(json.RawMessage(book), func(string) int64 { return 3 }, func(string, string) (Referred, bool) { return Referred{}, false }, runeSize, nil))
	for _, want := range []string{
		`{"kind":"page","id":"p1","title":"図","type":"@matomezu/drawing:drawing","size":`,
		`{"kind":"binder","id":"f1","title":"スライド","pageType":"@matomezu/slide-page:slide","lineup":[{"kind":"page","id":"s1","title":"1","type":"@matomezu/slide-page:slide","size":`,
		`{"kind":"binder","id":"f2","title":"空","pageType":"@matomezu/slide-page:slide","lineup":[]}`,
	} {
		if !strings.Contains(outlined, want) {
			t.Fatalf("outline = %s; want %s", outlined, want)
		}
	}
	// ページには、そのページの版が付く
	if n := strings.Count(outlined, `,"version":3}`); n != 3 {
		t.Fatalf("outline = %s; want the version on each of the 3 pages", outlined)
	}
}

// runeSize は、ページの文字数（outlineBook の size。ビューが描く物の無いページ）
func runeSize(page json.RawMessage) int { return len([]rune(string(page))) }

// 並びを替えるとき、バインダのバインダ背景は background で替え、並びのページは page で替える
func TestMapsTheBinderBackgroundApart(t *testing.T) {
	t.Parallel()
	lineup := []json.RawMessage{json.RawMessage(`{"kind":"binder","id":"f1","title":"","pageType":"slide","lineup":[{"kind":"page","id":"p1"}],"background":{"kind":"page","id":"bg","slide":[{"id":"s1"}]}}`)}
	out, err := mapLineup(lineup, func(p json.RawMessage) (json.RawMessage, error) { return json.RawMessage(`"page"`), nil },
		func(p json.RawMessage) (json.RawMessage, error) { return json.RawMessage(`"background"`), nil }, nil)
	if err != nil {
		t.Fatal(err)
	}
	if want := `"lineup":["page"],"background":"background"`; !strings.Contains(string(out[0]), want) {
		t.Fatalf("binder = %s; want %s", out[0], want)
	}
}

// AI の read_book のバインダ背景は、id と形の数と形が持つ名前だけ（形の位置は見せない）
func TestTheAIReadsTheBinderBackgroundAsItsTexts(t *testing.T) {
	t.Parallel()
	_, s := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	const book = `{"id":"b1","title":"T","lineup":[{"kind":"binder","id":"f1","title":"スライド","pageType":"@matomezu/slide-page:slide","lineup":[` +
		`{"kind":"page","id":"s1","type":"@matomezu/slide-page:slide","title":"1","paper":"@matomezu/base:ratio-16x9","orientation":"landscape"}],` +
		`"background":{"kind":"page","id":"bg","type":"@matomezu/slide-page:slide","title":"","paper":"@matomezu/base:ratio-16x9","orientation":"landscape",` +
		`"slide":[{"id":"t1","x":10,"y":10,"item":"@matomezu/slide:slide-text","props":{"text":"社名"}}]}}]}`
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	for _, q := range []string{"", "?outline=1"} {
		_, shown := send(t, "GET", s.URL+"/api/ai/books/b1"+q, "", ai)
		if !strings.Contains(shown, `"background":{"id":"bg","shapes":1,"texts":["社名"]}`) || strings.Contains(shown, `"x":10`) {
			t.Fatalf("ai book%s = %s", q, shown)
		}
	}
}

// AI の read_background は、バインダ背景のページを read_page と同じ形で（形の位置も）答え、read_page はバインダ背景のページを読まない。
// バインダ背景を持たないバインダ・無いバインダは 404
func TestTheAIReadsTheBinderBackgroundWhole(t *testing.T) {
	t.Parallel()
	_, s := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	const book = `{"id":"b1","title":"T","lineup":[{"kind":"binder","id":"f1","title":"スライド","pageType":"@matomezu/slide-page:slide","lineup":[` +
		`{"kind":"page","id":"s1","type":"@matomezu/slide-page:slide","title":"1","paper":"@matomezu/base:ratio-16x9","orientation":"landscape"}],` +
		`"background":{"kind":"page","id":"bg","type":"@matomezu/slide-page:slide","title":"","paper":"@matomezu/base:ratio-16x9","orientation":"landscape",` +
		`"slide":[{"id":"t1","x":10,"y":10,"item":"@matomezu/slide:slide-text","props":{"text":"社名"}}]}}]}`
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	code, shown := send(t, "GET", s.URL+"/api/ai/binders/f1/background", "", ai)
	if code != 200 || !strings.Contains(shown, `"x":10`) || !strings.Contains(shown, `"folder":"f1"`) || !strings.Contains(shown, `"entry":{"kind":"book","id":"b1"}`) || !strings.Contains(shown, `"version":`) {
		t.Fatalf("background = %d %s", code, shown)
	}
	if code, outline := send(t, "GET", s.URL+"/api/ai/binders/f1/background?outline=1", "", ai); code != 200 || !strings.Contains(outline, `"t1"`) {
		t.Fatalf("outline = %d %s", code, outline)
	}
	for _, path := range []string{"/api/ai/pages/bg", "/api/ai/binders/s1/background", "/api/ai/binders/none/background"} {
		if code, body := send(t, "GET", s.URL+path, "", ai); code != 404 {
			t.Fatalf("%s = %d %s", path, code, body)
		}
	}
}

// AI の read_background でページを指すと、背景を持つタイプのページの背景を、read_page と同じ形で答える（中身はエンジンのテスト）。annotations は背景の形に付いた物だけ。
// 背景を持たないタイプのページ・バインダ背景のページ・無いページは 404
func TestTheAIReadsThePageBackgroundWhole(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	const book = `{"id":"b1","title":"T","lineup":[` +
		`{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"図","paper":"@matomezu/base:a4","orientation":"landscape",` +
		`"items":[{"id":"a","item":"@matomezu/box:shape-nest-box","x":100,"y":100,"props":{}}],` +
		`"slide":[{"id":"t1","x":10,"y":10,"item":"@matomezu/slide:slide-text","props":{"text":"社名"}}]},` +
		`{"kind":"binder","id":"f1","title":"スライド","pageType":"@matomezu/slide-page:slide","lineup":[` +
		`{"kind":"page","id":"s1","type":"@matomezu/slide-page:slide","title":"1","paper":"@matomezu/base:ratio-16x9","orientation":"landscape"}],` +
		`"background":{"kind":"page","id":"bg","type":"@matomezu/slide-page:slide","title":"","paper":"@matomezu/base:ratio-16x9","orientation":"landscape","slide":[]}}]}`
	if code, body := send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+book+`,"base":0}`, nil); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	ai := writerAI(t, s.URL)
	for i, anchor := range []string{"a", "t1"} {
		postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+aiRoom+`","anchors":["`+anchor+`"],"text":"x","removeOnRead":false},"on":{"page":"p1"},"lang":"ja","ids":["c`+strconv.Itoa(i)+`"],"now":"2026-11-02T00:00:00.000Z"}`)
	}
	code, shown := send(t, "GET", s.URL+"/api/ai/pages/p1/background", "", ai)
	if code != 200 || !strings.Contains(shown, `"x":10,`) || !strings.Contains(shown, `"entry":{"kind":"book","id":"b1"}`) || !strings.Contains(shown, `"version":`) ||
		!strings.Contains(shown, `"id":"c1"`) || strings.Contains(shown, `"id":"c0"`) {
		t.Fatalf("background = %d %s", code, shown)
	}
	if code, page := send(t, "GET", s.URL+"/api/ai/pages/p1", "", ai); code != 200 || strings.Contains(page, `"x":10,`) || !strings.Contains(page, `"background":{"shapes":1,"texts":["社名"]}`) {
		t.Fatalf("read_page = %d %s", code, page)
	}
	for _, path := range []string{"/api/ai/pages/s1/background", "/api/ai/pages/bg/background", "/api/ai/pages/none/background"} {
		if code, body := send(t, "GET", s.URL+path, "", ai); code != 404 {
			t.Fatalf("%s = %d %s", path, code, body)
		}
	}
}
