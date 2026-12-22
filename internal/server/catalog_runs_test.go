package server

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

const manualYard = "library-backyard-@matomezu/manual:manuals"

func TestCatalogManual(t *testing.T) {
	t.Parallel()
	_, h := newServerOn(t, Options{}, libraryStore(t, false))
	h.mu.Lock()
	books := h.shownBackyardBooksHeld(manualYard)
	if len(books) != 2 || books[0].Provider != "@matomezu/manual" || len(h.folders[books[0].ID].entries) == 0 {
		h.mu.Unlock()
		t.Fatalf("books: %+v", books)
	}
	id := books[0].ID
	page := h.folders[id].entries[0]
	initial := h.pages[page].version
	h.runCatalog(catalogRebuilt)
	again := h.pages[page].version
	h.mu.Unlock()
	if initial != again {
		t.Fatal("rewrote unchanged edition")
	}
	done, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"@matomezu/base:lang":"matomezu:ja"}}`), nil))
	if err != nil || !done.OK {
		t.Fatalf("language: %+v %v", done, err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if !strings.Contains(string(h.pages[page].body), "自動の判定") || !strings.Contains(string(h.folders[id].body), "Codex の設定") {
		t.Fatalf("book: %s, page: %.200s", h.folders[id].body, h.pages[page].body)
	}
}

// 利用者と参加した AI が同じ原本を読む。付箋とマークは通常のブックと同じ口。
func TestManualOriginal(t *testing.T) {
	t.Parallel()
	s, h := newServerOn(t, Options{}, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	h.mu.Lock()
	room := h.actorOfParticipantHeld(a).Workroom
	if len(h.folders[manualYard].entries) != 2 {
		h.mu.Unlock()
		t.Fatal("expected the bundled manual")
	}
	id := h.folders[manualYard].entries[0]
	if len(h.folders[id].entries) == 0 {
		h.mu.Unlock()
		t.Fatal("empty manual")
	}
	page := h.folders[id].entries[0]
	h.mu.Unlock()
	for _, step := range []struct {
		action, args string
		on           *engine.On
	}{
		{"page-update", `{"title":"x"}`, &engine.On{Page: page}},
		{"page-add", `{"type":"@matomezu/markdown:markdown","title":"x"}`, &engine.On{Book: id}},
		{"page-remove", `{"page":"` + page + `"}`, &engine.On{Book: id}},
		{"entry-rename", `{"entry":"` + id + `","title":"x"}`, nil},
		{"entry-remove", `{"entry":"` + page + `"}`, nil},
		{"entry-move", `{"entry":"` + page + `","into":"` + id + `"}`, nil},
	} {
		for _, by := range []string{"window", "ai"} {
			p := performOne("@matomezu/base:"+step.action, json.RawMessage(step.args), step.on)
			if by == "ai" {
				p.By = by
				p.Participant = a
			}
			done, err := h.Perform(p)
			if err != nil || done.OK || done.Reason == "bad-args" || done.Reason == "no-action" {
				t.Errorf("%s %s: %+v %v", by, step.action, done, err)
			}
		}
	}
	for _, op := range []string{"note-add", "mark-add"} {
		fields := ""
		if op == "note-add" {
			fields = `,"text":"確認","removeOnRead":false`
		}
		done, err := h.Perform(performOne("@matomezu/base:"+op, json.RawMessage(`{"workroom":"`+room+`","anchors":["`+id+`"]`+fields+`}`), &engine.On{Book: id}))
		if err != nil || !done.OK {
			t.Errorf("%s: %+v %v", op, done, err)
		}
	}
}

func TestManualProvider(t *testing.T) {
	t.Parallel()
	s, h := newServerOn(t, Options{}, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	h.mu.Lock()
	room := h.actorOfParticipantHeld(a).Workroom
	bundled := len(h.shownBackyardBooksHeld(manualYard))
	h.mu.Unlock()
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	dir := pluginDir(t, "docs", map[string]string{
		"index.ts": `export default {id:"docs",messages:{id:"docs:messages",messages:{"docs:Title":{en:"Guide"}}},enumValues:["second","invalid","first"].map(k=>({id:"docs:"+k,enum:"@matomezu/manual:manual",title:"docs:Title",aiDescription:"Guide",data:{version:1,editions:{[k==="invalid"?"ja":"en"]:{title:k,pages:["intro","old"].map(id=>({id,title:id,type:"@matomezu/markdown:markdown",fields:{text:"hello"}}))}}}}))}`,
		"ui.tsx":   "export default 1",
	})
	if _, err := h.InstallPlugin(pathSource(dir), false); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, h, `["docs"]`)
	h.mu.Lock()
	rows := h.shownBackyardBooksHeld(manualYard)
	if len(rows) != bundled+2 || len(h.folders[rows[bundled].ID].entries) != 2 || rows[bundled].Title != "second" || rows[bundled+1].Title != "first" || rows[bundled].Provider != "docs" {
		h.mu.Unlock()
		t.Fatalf("books %+v failed=%v disabled=%v providers=%v", rows, h.failed, h.disabled, h.catalogProviders)
	}
	if len(h.catalogWarned) != 1 || h.catalogWarned[0] != "docs" {
		t.Errorf("invalid article: warnings %v", h.catalogWarned)
	}
	id := rows[bundled].ID
	page := h.folders[id].entries[0]
	old := h.folders[id].entries[1]
	h.mu.Unlock()
	for _, anchor := range []string{page, old} {
		for _, op := range []string{"note-add", "mark-add"} {
			fields := ""
			if op == "note-add" {
				fields = `,"text":"確認","removeOnRead":false`
			}
			done, err := h.Perform(performOne("@matomezu/base:"+op, json.RawMessage(`{"workroom":"`+room+`","anchors":[{"field":"text","start":0,"end":5}]`+fields+`}`), &engine.On{Page: anchor}))
			if err != nil || !done.OK {
				t.Fatalf("%s %+v %v", op, done, err)
			}
		}
	}
	next := copyDir(t, dir, func(name, text string) string {
		if name == "matomezu.json" {
			return strings.Replace(text, "1.0.0", "1.1.0", 1)
		}
		return strings.NewReplacer(`"intro","old"`, `"new","intro"`, "hello", "hello updated", "version:1", "version:2").Replace(text)
	})
	if _, err := h.InstallPlugin(pathSource(next), false); err != nil {
		t.Fatal(err)
	}
	enablePlugins(t, h, `["docs"]`)
	h.mu.Lock()
	var notes []struct{ Anchors []struct{ Start, End int } }
	if err := json.Unmarshal(h.annotations[page], &notes); err != nil || len(notes) != 2 || !strings.Contains(string(h.pages[page].body), "updated") || h.pages[old].body != nil || h.annotations[old] != nil {
		t.Errorf("edition update: %s %s %v", h.annotations[page], h.pages[page].body, err)
	}
	for _, n := range notes {
		if len(n.Anchors) != 1 || n.Anchors[0].Start != 0 || n.Anchors[0].End != 5 {
			t.Errorf("anchors %+v", n)
		}
	}
	h.mu.Unlock()
	enablePlugins(t, h, `[]`)
	h.mu.Lock()
	if !h.outOfSight(id) || !h.outOfSight(page) || h.visitorSees(page) || len(h.shownBackyardBooksHeld(manualYard)) != bundled {
		t.Error("disabled book still visible")
	}
	h.mu.Unlock()
	enablePlugins(t, h, `["docs"]`)
	h.mu.Lock()
	if h.outOfSight(page) || !h.visitorSees(page) || len(h.folders[manualYard].entries) != bundled+2 || h.folders[manualYard].entries[bundled] != id {
		t.Error("original not restored")
	}
	h.mu.Unlock()
	if err := h.UninstallPlugin("docs"); err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.folders[manualYard].entries) != bundled || h.folders[id].body != nil || h.pages[page].body != nil || h.annotations[page] != nil {
		t.Error("original not removed")
	}
}
