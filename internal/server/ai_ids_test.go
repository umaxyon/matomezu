package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// エンドポイント(MCP)（/api/ai/ の口）の全部が、答えの id を縮めるかの表 shortenedPatterns に載っている（表には足した口だけが載っている）
func TestShortenedPatternsCoverEveryAIRoute(t *testing.T) {
	t.Parallel()
	routes := Handler(Options{Token: "secret"}).(*lanRoutes)
	registered := map[string]bool{}
	for _, pattern := range routes.all {
		path := pattern
		if _, p, ok := strings.Cut(pattern, " "); ok {
			path = p
		}
		if strings.HasPrefix(path, "/api/ai/") {
			registered[pattern] = true
			if _, ok := shortenedPatterns[pattern]; !ok {
				t.Errorf("%s is not in shortenedPatterns; write whether its answers are shortened", pattern)
			}
		}
	}
	for pattern := range shortenedPatterns {
		if !registered[pattern] {
			t.Errorf("%s is in shortenedPatterns but is not an AI route", pattern)
		}
	}
}

// 受けた値は、ちょうど 8 文字の小文字の 16 進で、知っている id の 1 つにだけ当たるときだけ完全な id に直す。2 つ以上なら候補を添えて断る
func TestIDHeadsFull(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	h.mu.Lock()
	h.pages["bbbb2222-0000-4000-8000-000000000002"] = newPageRow(json.RawMessage(`{"title":"Two"}`), 1)
	h.mu.Unlock()
	heads := idHeads{
		"aaaa1111": {{id: "aaaa1111-0000-4000-8000-000000000001", kind: "page"}},
		"bbbb2222": {
			{id: "bbbb2222-0000-4000-8000-000000000002", kind: "page"},
			{id: "bbbb2222-0000-4000-8000-000000000003", kind: "@matomezu/taskboard:ticket"},
		},
	}
	for _, c := range []struct{ in, want, refused string }{
		{"aaaa1111", "aaaa1111-0000-4000-8000-000000000001", ""},
		{"aaaa1111-0000-4000-8000-000000000001", "aaaa1111-0000-4000-8000-000000000001", ""},
		{"cccc3333", "cccc3333", ""},
		{"AAAA1111", "AAAA1111", ""},
		{"aaaa11110", "aaaa11110", ""},
		{"aaaa1111ff", "aaaa1111ff", ""},
		{"bbbb2222", "bbbb2222", `bbbb2222-0000-4000-8000-000000000002 (page "Two"), bbbb2222-0000-4000-8000-000000000003 (@matomezu/taskboard:ticket)`},
	} {
		got, refusal := h.fullID(heads, c.in)
		if got != c.want || (c.refused == "") != (refusal == "") || !strings.Contains(refusal, c.refused) {
			t.Errorf("fullID(%q) = %q, %q; want %q, %q", c.in, got, refusal, c.want, c.refused)
		}
	}
}

// エンドポイント(MCP)は、パスの値・クエリの値・perform の宛先に、id の先頭 8 文字を受ける
func TestAITakesIDHeads(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	auth := map[string]string{"Authorization": "Bearer secret", "Cookie": ""}
	if code, body := send(t, "GET", s.URL+"/api/ai/pages/"+page[:8], "", auth); code != 200 || !strings.Contains(body, `"id":"`+page[:8]+`"`) {
		t.Fatalf("read_page by the head = %d %s", code, body)
	}
	h.mu.Lock()
	book := h.bookOfPage(page)
	folder := h.places[book]
	h.mu.Unlock()
	if code, body := send(t, "GET", s.URL+"/api/ai/books/"+book[:8], "", auth); code != 200 || !strings.Contains(body, `"id":"`+book[:8]+`"`) {
		t.Fatalf("read_book by the head = %d %s", code, body)
	}
	if code, body := send(t, "GET", s.URL+"/api/ai/folder?folder="+folder[:8], "", auth); code != 200 || !strings.Contains(body, `"id":"`+book[:8]+`"`) {
		t.Fatalf("read_folder by the head = %d %s", code, body)
	}
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:page-update", "args": map[string]any{"title": "Renamed"}, "on": engine.On{Page: page[:8]}, "versions": map[string]int64{page[:8]: h.PageVersion(page)}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), joinedAI(t, s)); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Fatalf("perform on the head = %d %s", code, body)
	}
	h.mu.Lock()
	renamed := strings.Contains(string(h.pages[page].body), "Renamed")
	h.mu.Unlock()
	if !renamed {
		t.Fatalf("the page was not renamed")
	}
}

// perform の引数: id の入る所（許可スコープが名乗る引数と idRef の印の所）の先頭 8 文字は完全な id に直し、ほかの所に知っている id の先頭 8 文字が来たら断る
func TestAIArgsTakeIDHeadsOnlyWhereDeclared(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	ai := joinedAI(t, s)
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:page-update", "args": map[string]any{"title": page[:8]}, "on": engine.On{Page: page}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai); code != 200 || !strings.Contains(body, `"reason":"full-id-needed"`) || !strings.Contains(body, "write it in words") || !strings.Contains(body, page) {
		t.Fatalf("a head where no id is declared = %d %s", code, body)
	}
	h.mu.Lock()
	book := h.bookOfPage(page)
	h.mu.Unlock()
	req, _ = json.Marshal(map[string]any{"action": "@matomezu/base:entry-trash", "args": map[string]any{"entry": book[:8]}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Fatalf("a head in the entry the scope names = %d %s", code, body)
	}
	// idRef の印の所（クエスチョンの説明のページ detail）の先頭 8 文字は、完全な id にして書く
	req, _ = json.Marshal(map[string]any{"action": "@matomezu/base:worker-page-add", "args": map[string]any{"type": "@matomezu/markdown:markdown", "title": "detail"}})
	_, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai)
	var added struct{ Result struct{ Page string } }
	if json.Unmarshal([]byte(body), &added) != nil || len(added.Result.Page) != idHeadLen {
		t.Fatalf("worker-page-add = %s", body)
	}
	detail := fullIDs(h, `"`+added.Result.Page+`"`)
	question := map[string]any{"title": "Q", "question": "q?", "detail": added.Result.Page}
	req, _ = json.Marshal(map[string]any{"action": "@matomezu/question:question-ask", "args": map[string]any{"title": "Q", "questions": []any{question}}})
	_, body = send(t, "POST", s.URL+"/api/ai/perform", string(req), ai)
	var asked struct{ Result struct{ Pages []string } }
	if json.Unmarshal([]byte(fullIDs(h, body)), &asked) != nil || len(asked.Result.Pages) != 1 {
		t.Fatalf("question-ask = %s", body)
	}
	h.mu.Lock()
	stored := string(h.pages[asked.Result.Pages[0]].body)
	h.mu.Unlock()
	if !strings.Contains(stored, `"detail":`+detail) {
		t.Fatalf("the question page = %s; want detail %s", stored, detail)
	}
}

// 形が値で変わる引数（置くアイテムの項目）も、そのアイテムの idRef の印の所（スクラップボックスの page）の先頭 8 文字を完全な id にして書く
func TestAIItemPropsTakeIDHeads(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	h.mu.Lock()
	book := h.bookOfPage(page)
	h.mu.Unlock()
	out, err := h.Perform(performOne("@matomezu/base:page-add", json.RawMessage(`{"type":"@matomezu/drawing:drawing","title":"Shown"}`), &engine.On{Book: book}))
	var added struct{ Page string }
	if err != nil || !out.OK || json.Unmarshal(out.Result, &added) != nil || len(added.Page) <= idHeadLen {
		t.Fatalf("page-add: %v %+v", err, out)
	}
	shown := added.Page
	props := map[string]any{"page": shown[:idHeadLen], "area": map[string]any{"x": 0, "y": 0, "w": 100, "h": 100}, "scale": 1}
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/paper:item-place", "args": map[string]any{"item": "@matomezu/scrap:shape-scrap-box", "props": props}, "on": engine.On{Page: page[:idHeadLen]}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), joinedAI(t, s)); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Fatalf("item-place with the page's first 8 characters = %d %s", code, body)
	}
	h.mu.Lock()
	stored := string(h.pages[page].body)
	h.mu.Unlock()
	if !strings.Contains(stored, `"page":"`+shown+`"`) {
		t.Fatalf("the page = %s; want the scrap box's page %s", stored, shown)
	}
}

// 参照エントリ自身の id も知っている id: 答えでは先頭 8 文字に縮め、idRef の印の所（reference-remove の reference）では先頭 8 文字を戻す
func TestAIReferenceIDHeads(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	out, err := h.Perform(performOne("@matomezu/base:book-create", json.RawMessage(`{"title":"R"}`), nil))
	var made struct{ Book string }
	if err != nil || !out.OK || json.Unmarshal(out.Result, &made) != nil {
		t.Fatalf("book-create: %v %+v", err, out)
	}
	out, err = h.Perform(performOne("@matomezu/base:reference-add", json.RawMessage(`{"of":{"kind":"page","id":"`+page+`"}}`), &engine.On{Book: made.Book}))
	var ref struct{ Reference string }
	if err != nil || !out.OK || json.Unmarshal(out.Result, &ref) != nil || len(ref.Reference) <= idHeadLen {
		t.Fatalf("reference-add: %v %+v", err, out)
	}
	ai := joinedAI(t, s)
	if code, body := send(t, "GET", s.URL+"/api/ai/books/"+made.Book, "", ai); code != 200 || !strings.Contains(body, `"`+ref.Reference[:idHeadLen]+`"`) || strings.Contains(body, ref.Reference) {
		t.Fatalf("read_book = %d %s; want the reference as %s", code, body, ref.Reference[:idHeadLen])
	}
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:reference-remove", "args": map[string]any{"reference": ref.Reference[:idHeadLen]}, "on": engine.On{Book: made.Book}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Fatalf("reference-remove by the first 8 characters = %d %s", code, body)
	}
	if b := h.Book(made.Book); b == nil || strings.Contains(string(b.Body), ref.Reference) {
		t.Fatalf("the reference is still in the book")
	}
}

// 先頭 8 文字がほかの知っている id と重なる id は、答えでも縮めずに完全な id で見せる
func TestAIAnswerGivesACollidingIDInFull(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	h.mu.Lock()
	book := h.bookOfPage(page)
	h.places[book[:idHeadLen]+"-ffff-4fff-8fff-ffffffffffff"] = h.places[book]
	h.mu.Unlock()
	auth := map[string]string{"Authorization": "Bearer secret", "Cookie": ""}
	if code, body := send(t, "GET", s.URL+"/api/ai/books/"+book, "", auth); code != 200 || !strings.Contains(body, `"id":"`+book+`"`) {
		t.Fatalf("read_book = %d %s; want the full id %s", code, body, book)
	}
}

// アセットの 64 文字の 16 進の id も、答えでは先頭 8 文字に縮め、idRef の印の所（画像のページの asset）では先頭 8 文字を戻す
func TestAIAssetIDHeads(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	ai := joinedAI(t, s)
	octet := map[string]string{"Content-Type": "application/octet-stream"}
	for k, v := range ai {
		octet[k] = v
	}
	_, body := send(t, "POST", s.URL+"/api/ai/assets", `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"/>`, octet)
	var imported struct{ Asset string }
	if json.Unmarshal([]byte(body), &imported) != nil || len(imported.Asset) != idHeadLen {
		t.Fatalf("import_image = %s; want the asset as its first 8 characters", body)
	}
	ids, err := h.store.AssetIDs()
	if err != nil || len(ids) != 1 || ids[0][:idHeadLen] != imported.Asset {
		t.Fatalf("assets = %v, %v", ids, err)
	}
	h.mu.Lock()
	folder := imagesFolder(t, h)
	h.mu.Unlock()
	args := map[string]any{"folder": folder, "type": "@matomezu/image:image", "fields": map[string]any{"asset": imported.Asset, "width": 8, "height": 4}}
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:page-create", "args": args})
	_, body = send(t, "POST", s.URL+"/api/ai/perform", string(req), ai)
	var made struct{ Result struct{ Page string } }
	if json.Unmarshal([]byte(fullIDs(h, body)), &made) != nil || made.Result.Page == "" {
		t.Fatalf("page-create = %s", body)
	}
	h.mu.Lock()
	stored := string(h.pages[made.Result.Page].body)
	h.mu.Unlock()
	if !strings.Contains(stored, `"asset":"`+ids[0]+`"`) {
		t.Fatalf("the image page = %s; want asset %s", stored, ids[0])
	}
}

// fullIDs は、エンドポイント(MCP)の答え s の中の id の先頭 8 文字（"" で囲まれた物）を、完全な id に戻した文（AI の答えの id を、常駐の中や画面の口で使うテストのため）
func fullIDs(h *Hub, s string) string {
	heads := h.idHeads()
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '"' && i+idHeadLen+1 < len(s) && s[i+idHeadLen+1] == '"' && isIDHead(s[i+1:i+idHeadLen+1]) {
			if hits := heads[s[i+1:i+idHeadLen+1]]; len(hits) == 1 {
				b.WriteString(`"` + hits[0].id)
				i += idHeadLen
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

// 文に埋めた印の id は、知っている id で先頭 8 文字がほかと重ならない物だけ先頭 8 文字にし、ほかは完全な id で、どれも印を外す。fullMarked は印だけ外す
func TestMarkedIDsInText(t *testing.T) {
	t.Parallel()
	heads := idHeads{
		"aaaa1111": {{id: "aaaa1111-0000-4000-8000-000000000001", kind: "page"}},
		"bbbb2222": {{id: "bbbb2222-0000-4000-8000-000000000002", kind: "page"}, {id: "bbbb2222-0000-4000-8000-000000000003", kind: "book"}},
	}
	text := "page " + idInText("aaaa1111-0000-4000-8000-000000000001") + " in book " + idInText("bbbb2222-0000-4000-8000-000000000003") +
		", ticket " + idInText("cccc3333-0000-4000-8000-000000000004") + ", and aaaa1111-0000-4000-8000-000000000001 as written"
	want := "page aaaa1111 in book bbbb2222-0000-4000-8000-000000000003, ticket cccc3333-0000-4000-8000-000000000004, and aaaa1111-0000-4000-8000-000000000001 as written"
	if got := heads.short(text); got != want {
		t.Errorf("short = %q, want %q", got, want)
	}
	full := "page aaaa1111-0000-4000-8000-000000000001 in book bbbb2222-0000-4000-8000-000000000003, ticket cccc3333-0000-4000-8000-000000000004, and aaaa1111-0000-4000-8000-000000000001 as written"
	if got := fullMarked(text); got != full {
		t.Errorf("fullMarked = %q, want %q", got, full)
	}
}

// 答えをためずに流す口は、すべてエンドポイント(MCP)に含まれる（ほかの口の答えは、文に埋めた印の id を shortWriter が縮める）
func TestStreamedPatternsAreAIRoutes(t *testing.T) {
	t.Parallel()
	for pattern := range streamedPatterns {
		if _, ok := shortenedPatterns[pattern]; !ok {
			t.Errorf("%s is in streamedPatterns but is not an AI route", pattern)
		}
	}
}

// matomezu が組む文（断った理由の文）に埋めた id も、エンドポイント(MCP)の答えでは先頭 8 文字に縮み、印は残らない
func TestAIAnswerShortensIDsInComposedText(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/taskboard:ticket-update", "args": map[string]any{"name": "x"}, "on": engine.On{Record: page[:8]}})
	code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), joinedAI(t, s))
	if code != 200 || !strings.Contains(body, "with the id "+page[:8]+" (") || strings.Contains(body, idMarkOpen) || strings.Contains(body, page) {
		t.Fatalf("perform = %d %s; want the refusal naming the record by %s", code, body, page[:8])
	}
}

// 起こす知らせは、キューに入れるときに、文に埋めた印の id を AI に見せる形にする（1 回の知らせに入るかと貸した文の突き合わせは縮めた文で）
func TestWakeShortensIDsInComposedText(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	other := "dddd4444-0000-4000-8000-000000000005"
	h.mu.Lock()
	h.enqueueWake(wakeItem{participant: "p-marked", kind: wakeHost, line: "page " + idInText(page) + " and " + idInText(other)})
	got := h.wakeQueue["p-marked"][0].line
	delete(h.wakeQueue, "p-marked")
	h.mu.Unlock()
	if want := "page " + page[:8] + " and " + other; got != want {
		t.Fatalf("queued line = %q, want %q", got, want)
	}
}

// 断りに並べる候補の題名は、AI に見せない物（ゴミ箱の中・隠しページ・読めない物のフォルダの中・開けないブック）では出さない（id と種類は残す）。見える物の題名は出す。
// 先頭 8 文字が重なったとき（ambiguous-id）も、1 つにだけ当たって完全な id が要るとき（full-id-needed）も同じ
func TestRefusalsLeaveOutTheTitlesOfWhatAIDoesNotSee(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	ai := joinedAI(t, s)
	const tail = "-0000-4000-8000-00000000000"
	const seen = "abcd0001" + tail + "1"
	unseen := map[string]string{}
	h.mu.Lock()
	put := func(id, title, at string, hidden bool) {
		body, _ := json.Marshal(map[string]any{"kind": "page", "id": id, "type": "@matomezu/markdown:markdown", "title": title, "hidden": hidden})
		h.pages[id], h.places[id] = newPageRow(body, 1), at
	}
	put(seen, "Seen title", storage.HomeID, false)
	for i, c := range []struct {
		at     string
		hidden bool
	}{{storage.TrashID, false}, {storage.HomeID, true}, {storage.UnreadableID, false}} {
		n := string(rune('2' + i))
		put("abcd0001"+tail+n, "Secret "+n, c.at, c.hidden)
		put("abcd000"+n+tail+n, "Secret "+n, c.at, c.hidden)
		unseen["abcd000"+n] = "abcd000" + n + tail + n
	}
	const broken = "abcd0005" + tail + "5"
	h.folders[broken] = newFolderRow(json.RawMessage(`{"id":"`+broken+`","title":"Secret 5","lineup":[]}`), 1)
	h.places[broken] = storage.HomeID
	h.bookWarnings[broken] = engine.BookWarning{Unreadable: true}
	unseen["abcd0005"] = broken
	h.mu.Unlock()

	check := func(what, body, reason string, want ...string) {
		t.Helper()
		if !strings.Contains(body, reason) || strings.Contains(body, "Secret") {
			t.Errorf("%s = %s; want %s without the titles AI does not see", what, body, reason)
		}
		for _, w := range want {
			if !strings.Contains(body, w) {
				t.Errorf("%s = %s; want %s in it", what, body, w)
			}
		}
	}
	perform := func(args map[string]any) string {
		req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:page-update", "args": args, "on": engine.On{Page: page}})
		_, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai)
		return body
	}
	all := []string{seen + " (page ", "Seen title", "abcd0001" + tail + "2 (page)", "abcd0001" + tail + "3 (page)", "abcd0001" + tail + "4 (page)"}
	_, body := send(t, "GET", s.URL+"/api/ai/pages/abcd0001", "", ai)
	check("read_page by a colliding head", body, "ambiguous-id", all...)
	check("a colliding head where no id is declared", perform(map[string]any{"title": "abcd0001"}), "full-id-needed", all...)
	for head, id := range unseen {
		check("the head of "+id+" as a value", perform(map[string]any{"title": head}), "full-id-needed", id)
		check("the head of "+id+" as a key", perform(map[string]any{"fields": map[string]any{head: 1}}), "full-id-needed", id)
	}
}
