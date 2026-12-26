package server

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// hiddenPagesHub は、隠しページを持つ書庫を置いた Hub: 書庫ホームの直下に、ブック b（ページ shown・隠しページ hidden・バインダ bd〈ページ slide・隠しページ hslide〉）と、
// ブックの外のページ out・隠しページ outhidden・中が隠しページ ohp だけのバインダ ob。ゴミ箱の中のページ trashed と、読めない物のフォルダの中のページ lost
func hiddenPagesHub(t *testing.T) *Hub {
	t.Helper()
	h := emptyHub(t)
	page := func(id string, hidden bool) string {
		body := `{"kind":"page","id":"` + id + `","type":"t","title":"` + id + `"`
		if hidden {
			body += `,"hidden":true`
		}
		return body + `}`
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	folder := func(id, body, at string) {
		h.folders[id] = newFolderRow(json.RawMessage(body), 1)
		if at != "" {
			h.places[id] = at
		}
	}
	folder(storage.HomeID, `{"folderRole":"home","id":"`+storage.HomeID+`","lineup":[{"kind":"book","id":"b"},{"kind":"page","id":"out"},{"kind":"page","id":"outhidden"},{"kind":"binder","id":"ob"}]}`, "")
	folder("ob", `{"folderRole":"binder","id":"ob","title":"ob","pageType":"t","lineup":[{"kind":"page","id":"ohp"}]}`, storage.HomeID)
	folder(storage.UnreadableID, `{"folderRole":"unreadable","id":"`+storage.UnreadableID+`","lineup":[]}`, "")
	folder("b", `{"folderRole":"book","id":"b","title":"b","lineup":[{"kind":"page","id":"shown"},{"kind":"page","id":"hidden"},{"kind":"binder","id":"bd"}]}`, storage.HomeID)
	folder("bd", `{"folderRole":"binder","id":"bd","title":"bd","pageType":"t","lineup":[{"kind":"page","id":"slide"},{"kind":"page","id":"hslide"}]}`, "b")
	for id, at := range map[string]string{
		"shown": "b", "hidden": "b", "slide": "bd", "hslide": "bd", "out": storage.HomeID, "outhidden": storage.HomeID, "ohp": "ob",
		"trashed": storage.TrashID, "lost": storage.UnreadableID,
	} {
		h.pages[id] = newPageRow(json.RawMessage(page(id, id == "hidden" || id == "hslide" || id == "outhidden" || id == "ohp")), 1)
		h.places[id] = at
	}
	h.books["b"] = newEntry(json.RawMessage(`{"id":"b","title":"b","lineup":[`+page("shown", false)+`,`+page("hidden", true)+
		`,{"kind":"binder","id":"bd","title":"bd","pageType":"t","lineup":[`+page("slide", false)+`,`+page("hslide", true)+`]}]}`), 1)
	return h
}

// AI と CLI に見せない物か（outOfSight）は、ゴミ箱の中・読めない物のフォルダの中の物と、隠しページ（バインダの中も。ブックの外も）と、中が隠しページだけのブックの外のバインダ。
// 隠しページを持つブックとバインダ（ブックの中なら、隠しページだけでも）は見せる
func TestOutOfSightTellsWhatIsNotThere(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, want := range map[string]bool{
		"shown": false, "slide": false, "out": false, "b": false, "bd": false,
		"hidden": true, "hslide": true, "outhidden": true, "trashed": true, "lost": true, "ob": true, "ohp": true,
	} {
		if got := h.outOfSight(id); got != want {
			t.Errorf("outOfSight(%s) = %v, want %v", id, got, want)
		}
	}
}

// show は、隠しページを出さない（no-page）
func TestShowRefusesAHiddenPage(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, err := h.shownOf(Show{Page: "hidden"}); !errors.Is(err, ErrNoPage) {
		t.Errorf("show a hidden page: %v, want no-page", err)
	}
}

// read_page は、隠しページを読ませない（無いページ）
func TestReadPageDoesNotFindAHiddenPage(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	if _, page := h.AIPageOf("hidden"); page != nil {
		t.Errorf("read_page of a hidden page = %s, want nothing", page)
	}
}

// 画像（read_image）が読むページは、AI に見せるページだけで、隠しページは入らない
func TestTheImagesOfAHiddenPageAreNotShownToAI(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.aiSeesPage("outhidden") {
		t.Error("AI sees the hidden page outside books")
	}
}

// 参照エントリが指す隠しページは見えない物にし、指すバインダの中のページの一覧からも除く
func TestAReferredHiddenPageIsNotVisible(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	if found, ok := h.Referred(storage.KindPage, "hidden"); !ok || found.Visible {
		t.Errorf("referred hidden page = %+v (%v), want there but not visible", found, ok)
	}
	found, _ := h.Referred(storage.KindBinder, "bd")
	if len(found.Pages) != 1 || found.Pages[0].ID != "slide" {
		t.Errorf("pages of the referred binder = %+v, want slide only", found.Pages)
	}
}

// read_book のブックの並びは、隠しページを除く（バインダの中も）
func TestReadBookLeavesOutHiddenPages(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	b := h.Book("b")
	if b == nil {
		t.Fatal("no book b")
	}
	var ids []string
	for _, p := range pagesOfBook(b.Body) {
		var head struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(p, &head)
		ids = append(ids, head.ID)
	}
	if !slices.Equal(ids, []string{"shown", "slide"}) {
		t.Errorf("pages of book b for AI = %v, want [shown slide]", ids)
	}
}

// read_folder の並びは、隠しページと、中が隠しページだけのブックの外のバインダを除く
func TestReadFolderLeavesOutHiddenPages(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	f := h.AIFolder("", "")
	if f == nil {
		t.Fatal("no library home")
	}
	for _, e := range f.Lineup {
		if e.ID == "outhidden" || e.ID == "ob" {
			t.Errorf("read_folder lists the hidden page: %+v", f.Lineup)
		}
	}
}

// 隠しページのアノテーションは残るが、AI の応えを待つ物には数えない
func TestAnnotationsOfAHiddenPageDoNotAwait(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.annotations["hidden"] = json.RawMessage(`[{"id":"n"}]`)
	if _, kept := h.annotatedIn([]string{"b"}); len(kept) != 0 {
		t.Errorf("annotated = %v, want nothing", kept)
	}
}

// ビジターの窓には、隠しページの行を渡さず、ブックの並びからも除く
func TestAVisitorDoesNotSeeAHiddenPage(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.visitorSees("hidden") {
		t.Error("a visitor sees the hidden page")
	}
	var book struct {
		Lineup []struct {
			ID string `json:"id"`
		} `json:"lineup"`
	}
	_ = json.Unmarshal(h.visitorLineup(h.folders["b"].body), &book)
	if len(book.Lineup) != 2 || book.Lineup[0].ID != "shown" || book.Lineup[1].ID != "bd" {
		t.Errorf("lineup of book b for visitors = %+v, want [shown bd]", book.Lineup)
	}
}

// 隠しページになった・隠しページでなくなったページは、ビジターの窓の知らせに、入れているフォルダの行を添えて並びを直させる（変わらないページには添えない）
func TestAVisitorLineupFollowsPagesHiddenOrShownAgain(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.visitorHanded["shown"] = true
	h.visitorHanded["out"] = true
	h.pages["shown"] = newPageRow(json.RawMessage(`{"kind":"page","id":"shown","type":"t","title":"shown","hidden":true}`), 2)
	h.pages["outhidden"] = newPageRow(json.RawMessage(`{"kind":"page","id":"outhidden","type":"t","title":"outhidden"}`), 2)
	notice := func(ids ...string) map[string]any {
		pages := []map[string]any{}
		for _, id := range ids {
			pages = append(pages, map[string]any{"id": id, "version": int64(2)})
		}
		return map[string]any{"pages": pages, "folders": []map[string]any{}}
	}
	holders := func(event map[string]any) []string {
		out := []string{}
		for _, f := range event["folders"].([]map[string]any) {
			out = append(out, f["id"].(string))
		}
		return out
	}
	if got := holders(h.withHoldersOfFlipped(notice("shown", "outhidden"))); !slices.Equal(got, []string{"b", storage.HomeID}) {
		t.Errorf("folders added = %v, want [b %s]", got, storage.HomeID)
	}
	if got := holders(h.withHoldersOfFlipped(notice("out"))); len(got) != 0 {
		t.Errorf("folders added for a page that did not flip = %v, want none", got)
	}
}

// 隠しページでなくなったページのアノテーションは、ビジターの窓への知らせに添える（見せる種類の物だけ。無ければ、窓に残る前の物を消す空の並び）。
// 2 枚を同時に戻しても、入れているフォルダの行を同じ書き込みで書いても添える。前から見せているページには添えない
func TestAVisitorGetsTheAnnotationsOfPagesShownAgain(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.visitorAnnotationKinds = map[string]bool{"@matomezu/base:note": true}
	note := `{"id":"n1","annotation":"@matomezu/base:note","anchors":[],"props":{}}`
	list := json.RawMessage(`[` + note + `,{"id":"n2","annotation":"@someone/else:secret","anchors":[],"props":{}}]`)
	h.visitorHanded["shown"], h.visitorHanded["b"] = true, true
	h.annotations["shown"], h.annotations["hidden"] = list, list
	pages := []map[string]any{}
	for _, id := range []string{"shown", "hidden", "hslide"} {
		h.pages[id] = newPageRow(json.RawMessage(`{"kind":"page","id":"`+id+`","type":"t","title":"`+id+`"}`), 2)
		pages = append(pages, map[string]any{"id": id, "page": h.pages[id].body, "version": int64(2)})
	}
	folders := []map[string]any{{"id": "b", "folder": h.folders["b"].body, "version": int64(1)}}
	got, _ := h.changedForVisitor(map[string]any{"pages": pages, "folders": folders, "annotations": map[string]json.RawMessage{}})["annotations"].(map[string]json.RawMessage)
	if string(got["hidden"]) != `[`+note+`]` {
		t.Errorf("annotations of a page shown again = %s, want only the note", got["hidden"])
	}
	if string(got["hslide"]) != "[]" {
		t.Errorf("annotations of a page shown again without any = %q, want []", got["hslide"])
	}
	if list, ok := got["shown"]; ok {
		t.Errorf("annotations of a page visitors already had = %s, want none sent", list)
	}
}

// 隠しページでなくなったページ（ブックの中も）にアノテーションが在れば、書いたあとにアノテーションを確かめ直す
func TestAnnotationsAreCheckedWhenAPageIsShownAgain(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.annotations["hidden"] = json.RawMessage(`[{"id":"n"}]`)
	write := func(body string) {
		plan := &writePlan{pages: []rowPut{{id: "hidden", body: json.RawMessage(body), version: 2}}, quiet: true}
		h.applyWrites(plan, engine.Output{}, Perform{}, "", "")
	}
	// 隠したまま書き直しても、確かめ直さない
	h.annotationWarnings = map[string][]engine.Warning{"hidden": {{Code: "stale"}}}
	write(`{"kind":"page","id":"hidden","type":"t","title":"renamed","hidden":true}`)
	if !slices.Contains(h.annotationWarnings["hidden"], engine.Warning{Code: "stale"}) {
		t.Error("the annotations were checked again though the page stayed hidden")
	}
	write(`{"kind":"page","id":"hidden","type":"t","title":"hidden"}`)
	if slices.Contains(h.annotationWarnings["hidden"], engine.Warning{Code: "stale"}) {
		t.Error("the annotations were not checked again after the page was shown again")
	}
}

// AI に見せるアノテーションの鳥レンジ表示対象に、AI に見せない物（ゴミ箱・読めない物のフォルダの中の物・隠しページ・開けないブック）の名前は添えない（ページの中の物に添えるページの名前も）
func TestShownNamedLeavesOutWhatIsNotShownToAI(t *testing.T) {
	t.Parallel()
	h := hiddenPagesHub(t)
	named := func(content string) string {
		return string(h.shownNamed(json.RawMessage(`{"id":"a","anchors":[{"regions":["screen:x"],"content":` + content + `}]}`)))
	}
	for content, title := range map[string]string{
		`{"kind":"page","id":"shown"}`:             `"name":"shown"`,
		`{"kind":"book","id":"b"}`:                 `"name":"b"`,
		`{"kind":"binder","id":"bd"}`:              `"name":"bd"`,
		`{"kind":"item","id":"i1","page":"slide"}`: `"pageName":"slide"`,
	} {
		if got := named(content); !strings.Contains(got, title) {
			t.Errorf("shownNamed(%s) = %s, want %s", content, got, title)
		}
	}
	unnamed := func(contents ...string) {
		t.Helper()
		for _, content := range contents {
			if got := named(content); strings.Contains(got, `"name"`) || strings.Contains(got, `"pageName"`) {
				t.Errorf("shownNamed(%s) = %s, want no name", content, got)
			}
		}
	}
	unnamed(`{"kind":"page","id":"trashed"}`, `{"kind":"page","id":"lost"}`, `{"kind":"page","id":"hidden"}`, `{"kind":"binder","id":"ob"}`,
		`{"kind":"item","id":"i1","page":"trashed"}`, `{"kind":"item","id":"i1","page":"hslide"}`)
	h.mu.Lock()
	h.bookWarnings["b"] = engine.BookWarning{Unreadable: true}
	h.mu.Unlock()
	unnamed(`{"kind":"book","id":"b"}`, `{"kind":"item","id":"i1","page":"shown"}`)
}
