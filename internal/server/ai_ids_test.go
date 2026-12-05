package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 受けた値は、ちょうど 8 文字の小文字の 16 進で、知っている id の 1 つにだけ当たるときだけ完全な id に直す。2 つ以上なら候補を添えて断る
func TestIDHeadsFull(t *testing.T) {
	t.Parallel()
	heads := idHeads{
		"aaaa1111": {{id: "aaaa1111-0000-4000-8000-000000000001", kind: "page", body: json.RawMessage(`{"title":"One"}`)}},
		"bbbb2222": {
			{id: "bbbb2222-0000-4000-8000-000000000002", kind: "page", body: json.RawMessage(`{"title":"Two"}`)},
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
		got, refusal := heads.full(c.in)
		if got != c.want || (c.refused == "") != (refusal == "") || !strings.Contains(refusal, c.refused) {
			t.Errorf("full(%q) = %q, %q; want %q, %q", c.in, got, refusal, c.want, c.refused)
		}
	}
}

// AI の口は、パスの値・クエリの値・perform の宛先に、id の頭 8 文字を受ける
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
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:page-update", "args": map[string]any{"title": "Renamed"}, "on": engine.On{Page: page[:8]}})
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

// perform の引数: id の入る所（許可スコープが名乗る引数と idRef の印の所）の頭は完全な id に直し、ほかの所に知っている id の頭が来たら断る
func TestAIArgsTakeIDHeadsOnlyWhereDeclared(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	ai := joinedAI(t, s)
	req, _ := json.Marshal(map[string]any{"action": "@matomezu/base:page-update", "args": map[string]any{"title": page[:8]}, "on": engine.On{Page: page}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai); code != 200 || !strings.Contains(body, `"reason":"full-id-needed"`) || !strings.Contains(body, page) {
		t.Fatalf("a head where no id is declared = %d %s", code, body)
	}
	h.mu.Lock()
	book := h.bookOfPage(page)
	h.mu.Unlock()
	req, _ = json.Marshal(map[string]any{"action": "@matomezu/base:entry-trash", "args": map[string]any{"entry": book[:8]}})
	if code, body := send(t, "POST", s.URL+"/api/ai/perform", string(req), ai); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Fatalf("a head in the entry the scope names = %d %s", code, body)
	}
	// idRef の印の所（クエスチョンの説明のページ detail）の頭は、完全な id にして書く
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

// fullIDs は、AI の口の答え s の中の id の頭（"" で囲まれた 8 文字）を、完全な id に戻した文（AI の答えの id を、常駐の中や画面の口で使うテストのため）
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
