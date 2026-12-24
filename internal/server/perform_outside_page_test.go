package server

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/storage"
)

// storedPage は、置き場所から読み直したページ id の行（無ければ空）
func storedPage(t *testing.T, store storage.Storage, id string) storage.Page {
	t.Helper()
	pages, err := store.Pages()
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range pages {
		if p.ID == id {
			return p
		}
	}
	return storage.Page{}
}

// storedAnnotations は、置き場所から読み直したページ id のアノテーション
func storedAnnotations(t *testing.T, store storage.Storage, id string) string {
	t.Helper()
	all, err := store.Annotations()
	if err != nil {
		t.Fatal(err)
	}
	return string(all[id])
}

// nextChanged は、窓への次の changed の知らせ（ほかの知らせは飛ばす）
func nextChanged(t *testing.T, lines <-chan string) string {
	t.Helper()
	for range 8 {
		if l := next(t, lines); strings.HasPrefix(l, "changed ") {
			return l
		}
	}
	t.Fatal("no changed")
	return ""
}

// AI は、ブックの外のページ（書庫ホームに直に在る h1）にも、page を宛先にするアクションとアノテーションのアクションを行える:
// 行が書かれ、版が進み、AI 編集チケットがそのページで開き、窓に changed が届く。利用者がそのページを直している間は being-edited で断られ、何も変わらない
// 書庫ホームの直下のページ h1 に箱 a を置いた物と、a に付けた読まれていない伝言 c-h1、ブックの外のバインダ n1 の中のページ n1b に四角 s を描いた物と、s に付けた読まれていない伝言 c-n1b（伝言の送り先は writerAI の AI のワークルーム aiRoom）
const (
	outsideH1 = `{"kind":"page","id":"h1","type":"@matomezu/drawing:drawing","title":"H1","paper":"@matomezu/base:a4","orientation":"landscape","defVersions":{"@matomezu/drawing:drawing":2},"items":[` +
		`{"id":"a","x":40,"y":40,"item":"@matomezu/box:shape-nest-box","w":64,"h":64,"props":{},"blocks":[{"id":"a-b0","text":"A"}]}]}`
	outsideH1Note  = `{"id":"c-h1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + aiRoom + `","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false}}`
	outsideN1b     = `{"kind":"page","id":"n1b","type":"@matomezu/slide-page:slide","title":"B","paper":"@matomezu/base:a4","orientation":"landscape","slide":[{"id":"s","item":"@matomezu/slide:slide-rectangle","x":30,"y":40,"w":60,"h":20,"props":{}}]}`
	outsideN1bNote = `{"id":"c-n1b","annotation":"@matomezu/base:note","anchors":["s"],"props":{"workroom":"` + aiRoom + `","text":"y","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false}}`
)

// outsidePageStore は、entriesStore の h1 を outsideH1 に、n1b を outsideN1b にし、伝言 outsideH1Note を h1 に、outsideN1bNote を n1b に付け、伝言の送り先のワークルーム aiRoom を置いた置き場所
func outsidePageStore(t *testing.T) storage.Storage {
	t.Helper()
	store := entriesStore(t)
	putRoom(t, store, aiRoom)
	if err := store.Apply(storage.Batch{
		Pages: []storage.RowWrite{
			{ID: "h1", Base: storedPage(t, store, "h1").Version, Body: json.RawMessage(outsideH1)},
			{ID: "n1b", Base: storedPage(t, store, "n1b").Version, Body: json.RawMessage(outsideN1b)},
		},
		Annotations: []storage.PageBody{{Page: "h1", Body: json.RawMessage(`[` + outsideH1Note + `]`)}, {Page: "n1b", Body: json.RawMessage(`[` + outsideN1bNote + `]`)}},
	}); err != nil {
		t.Fatal(err)
	}
	return store
}

// AI の読む口は、ブックの外のページも読める: read_page はそのページをステージエントリとして、入っている書庫のフォルダ・アノテーション・形の描いた位置と大きさを答え（目次・物 1 つも）、
// AI の応えを待つ物の一覧（フック）はブックの後ろにそのページの分を並べる。ブックの外のバインダの中のページは、そのバインダをステージエントリとして読め、
// read_folder はバインダの行に中のページの合計を、バインダを読んだ行にページごとの数を添える。ゴミ箱の中のページ（バインダの中も）は無い物として断る
func TestTheAIReadsAPageOutsideBooks(t *testing.T) {
	t.Parallel()
	s, _ := newServerOn(t, Options{}, outsidePageStore(t))
	reader := writerAI(t, s.URL) // 伝言の送り先のワークルームの AI
	const waiting = `{"id":"c-h1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + aiRoom + `","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false},"page":"h1","awaits":true,"workroom":"` + aiRoom + `"}`
	const where = `"entry":{"kind":"page","id":"h1"},"folder":"library-home",`
	const head = `{"annotations":[` + waiting + `],"brokenWords":[],` + where
	const inBinder = `{"id":"c-n1b","annotation":"@matomezu/base:note","anchors":["s"],"props":{"workroom":"` + aiRoom + `","text":"y","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false},"page":"n1b","awaits":true,"workroom":"` + aiRoom + `"}`
	for path, want := range map[string]string{
		"/api/ai/pages/h1":           head + `"overlaps":[],"page":` + outsideH1 + `,"placed":[{"id":"a","x":40,"y":40,"w":64,"h":64}],"truncated":[],"version":2}`,
		"/api/ai/pages/h1?outline=1": `{"annotations":[` + waiting + `],` + where + `"page":{`,
		"/api/ai/pages/h1?item=a":    head + `"item":{"id":"a",`,
		"/api/ai/pages/n1a":          `{"annotations":[],"brokenWords":[],"entry":{"kind":"binder","id":"n1"},"folder":"n1","page":{"kind":"page","id":"n1a",`,
		"/api/ai/pages/n1b":          `{"annotations":[` + inBinder + `],"brokenWords":[],"entry":{"kind":"binder","id":"n1"},"folder":"n1","page":{"kind":"page","id":"n1b",`,
		"/api/ai/pages/g1":           `{"annotations":[{"id":"c-g1","annotation":"@matomezu/note:note","anchors":[],"props":{},"page":"g1","awaits":false}],"brokenWords":[],"entry":{"kind":"page","id":"g1"},"folder":"d2",`,
	} {
		code, body := send(t, "GET", s.URL+path, "", reader)
		shown, colored := withoutColors(t, body)
		// 描いた色は、紙のページの全体と物を指したときに添え、目次と、答えないプレゼンテーションのページには添えない
		paper := path == "/api/ai/pages/h1" || path == "/api/ai/pages/h1?item=a" || path == "/api/ai/pages/g1"
		if code != 200 || !strings.HasPrefix(shown, want) || colored != paper {
			t.Fatalf("%s = %d %s; want it to begin with %s (colors %v)", path, code, body, want, paper)
		}
	}
	for _, page := range []string{"t1", "tn1", "dt1", "none"} {
		if code, body := send(t, "GET", s.URL+"/api/ai/pages/"+page, "", reader); code != 404 {
			t.Fatalf("page %s = %d %s; want 404", page, code, body)
		}
	}
	// read_folder は、応えを待つ物の在るページとブックの行に、その数を添える
	if _, got := send(t, "GET", s.URL+"/api/ai/folder", "", reader); !strings.Contains(got, `{"kind":"page","id":"h1","title":"H1","type":"@matomezu/drawing:drawing","awaiting":1}`) {
		t.Fatalf("read_folder = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/folder?folder=d1", "", reader); !strings.Contains(got, `{"kind":"binder","id":"n1","title":"N1","pageType":"@matomezu/slide-page:slide","awaiting":1}`) {
		t.Fatalf("read_folder d1 = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/folder?folder=n1", "", reader); !strings.Contains(got, `"lineup":[{"kind":"page","id":"n1a","title":"A","type":"@matomezu/slide-page:slide"},{"kind":"page","id":"n1b","title":"B","type":"@matomezu/slide-page:slide","awaiting":1}]`) {
		t.Fatalf("read_folder n1 = %s", got)
	}
	want := `{"awaiting":[{"entry":{"kind":"page","id":"h1"},"title":"H1","annotation":` + waiting + `,"brief":"x"},{"entry":{"kind":"binder","id":"n1"},"title":"N1","annotation":` + inBinder + `,"brief":"y"}],`
	if _, got := send(t, "GET", s.URL+"/api/ai/awaiting?session="+reader[aiwire.ParticipantHeader], "", ai); !strings.HasPrefix(got, want) {
		t.Fatalf("awaiting = %s; want it to begin with %s", got, want)
	}
}

func TestTheAIPerformsOnAPageOutsideBooks(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		lock    string // 窓が知らせる編集ロック（無ければ空）
		request string
		want    string // 答えの頭
		check   func(t *testing.T, store storage.Storage, hub *Hub, version int64)
	}{
		{
			name:    "page-update",
			request: `{"action":"@matomezu/base:page-update","args":{"title":"AI"},"on":{"page":"h1"}}`,
			want:    `{"ok":true`,
			check: func(t *testing.T, store storage.Storage, hub *Hub, version int64) {
				row := storedPage(t, store, "h1")
				if !strings.Contains(string(row.Body), `"title":"AI"`) || row.Version <= version || hub.PageVersion("h1") != row.Version {
					t.Fatalf("h1 = %s (version %d, hub %d); was version %d", row.Body, row.Version, hub.PageVersion("h1"), version)
				}
				if list := tickets(hub); len(list) != 1 || !slices.Equal(list[0].Unseen, []string{"h1"}) {
					t.Fatalf("tickets = %+v; want one with h1 unseen", list)
				}
			},
		},
		{
			name:    "note-read",
			request: `{"action":"@matomezu/base:note-read","args":{"note":"c-h1"},"on":{"page":"h1"}}`,
			want:    `{"ok":true`,
			check: func(t *testing.T, store storage.Storage, _ *Hub, _ int64) {
				if got := storedAnnotations(t, store, "h1"); !strings.Contains(got, `"id":"c-h1"`) || !strings.Contains(got, `"readAt":"`) {
					t.Fatalf("annotations of h1 = %s; want c-h1 read", got)
				}
			},
		},
		{
			name:    "page-update while the user edits the page",
			lock:    `{"h1":["h1"]}`,
			request: `{"action":"@matomezu/base:page-update","args":{"title":"AI"},"on":{"page":"h1"}}`,
			want:    `{"ok":false,"reason":"being-edited"}`,
			check: func(t *testing.T, store storage.Storage, hub *Hub, version int64) {
				row := storedPage(t, store, "h1")
				if !strings.Contains(string(row.Body), `"title":"H1"`) || row.Version != version || hub.PageVersion("h1") != version {
					t.Fatalf("h1 = %s (version %d, hub %d); want it unchanged at version %d", row.Body, row.Version, hub.PageVersion("h1"), version)
				}
				if list := tickets(hub); len(list) != 0 {
					t.Fatalf("tickets = %+v; want none", list)
				}
			},
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			store := outsidePageStore(t)
			s, hub := newServerOn(t, Options{}, store)
			writer := writerAI(t, s.URL)
			a := listen(t, s.URL)
			next(t, a)
			if c.lock != "" {
				send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":`+c.lock+`,"seq":1}`, nil)
			}
			version := hub.PageVersion("h1")
			_, got := send(t, "POST", s.URL+"/api/ai/perform", readFirst(t, s.URL, c.request, writer), writer)
			if !strings.HasPrefix(got, c.want) {
				t.Fatalf("perform = %s; want it to begin with %s", got, c.want)
			}
			c.check(t, store, hub, version)
			if c.lock == "" {
				if l := nextChanged(t, a); !strings.Contains(l, `"h1"`) {
					t.Fatalf("changed = %s; want it to tell h1", l)
				}
			}
		})
	}
}

// AI は、ブックの外のバインダの中のページ（n1 の n1a・n1b）にも、page を宛先にするアクションとアノテーションのアクションを行える（AI 編集チケットは、変えたページで開く）
func TestTheAIPerformsOnAPageInABinderOutsideBooks(t *testing.T) {
	t.Parallel()
	store := outsidePageStore(t)
	s, hub := newServerOn(t, Options{}, store)
	writer := writerAI(t, s.URL)
	version := hub.PageVersion("n1a")
	for _, request := range []string{
		`{"action":"@matomezu/base:page-update","args":{"title":"AI"},"on":{"page":"n1a"}}`,
		`{"action":"@matomezu/base:note-read","args":{"note":"c-n1b"},"on":{"page":"n1b"}}`,
	} {
		if _, got := send(t, "POST", s.URL+"/api/ai/perform", readFirst(t, s.URL, request, writer), writer); !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("perform %s = %s", request, got)
		}
	}
	if row := storedPage(t, store, "n1a"); !strings.Contains(string(row.Body), `"title":"AI"`) || row.Version <= version || hub.PageVersion("n1a") != row.Version {
		t.Fatalf("n1a = %s (version %d, hub %d); was version %d", row.Body, row.Version, hub.PageVersion("n1a"), version)
	}
	if got := storedAnnotations(t, store, "n1b"); !strings.Contains(got, `"id":"c-n1b"`) || !strings.Contains(got, `"readAt":"`) {
		t.Fatalf("annotations of n1b = %s; want c-n1b read", got)
	}
	if list := tickets(hub); len(list) != 1 || !slices.Equal(list[0].Unseen, []string{"n1a"}) {
		t.Fatalf("tickets = %+v; want one with n1a unseen", list)
	}
}

// AI は、ブックの外のバインダ（書庫ホームに直に在る n1）にも、book を宛先にするアクションを行える（宛先の book にバインダの id）:
// ページを足す・複製する・並べ替える・消すと、バインダの行と中のページの行が書かれ、AI 編集チケットが開く。ブックにだけ行えるアクションは no-book
func TestTheAIPerformsOnABinderOutsideBooks(t *testing.T) {
	t.Parallel()
	store := outsidePageStore(t)
	s, hub := newServerOn(t, Options{}, store)
	writer := writerAI(t, s.URL)
	for _, request := range []string{
		`{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/slide-page:slide","into":{"binder":"n1"},"title":"C"},"on":{"book":"n1"}}`,
		`{"action":"@matomezu/base:page-duplicate","args":{"page":"n1b","title":"B2"},"on":{"book":"n1"}}`,
		`{"action":"@matomezu/base:page-move","args":{"page":"n1a","index":3},"on":{"book":"n1"}}`,
		`{"action":"@matomezu/base:page-remove","args":{"page":"n1b"},"on":{"book":"n1"}}`,
	} {
		if _, got := send(t, "POST", s.URL+"/api/ai/perform", request, writer); !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("perform %s = %s", request, got)
		}
	}
	_, folder := send(t, "GET", s.URL+"/api/ai/folder?folder=n1", "", writer)
	for _, want := range []string{`"title":"C"`, `"title":"B2"`} {
		if !strings.Contains(folder, want) {
			t.Fatalf("folder n1 = %s; want %s", folder, want)
		}
	}
	if strings.Contains(folder, `"id":"n1b"`) || storedPage(t, store, "n1b").ID != "" {
		t.Fatalf("folder n1 = %s; n1b is removed", folder)
	}
	if got := storedAnnotations(t, store, "n1b"); got != "" && got != "[]" {
		t.Fatalf("annotations of n1b = %s; want none", got)
	}
	if list := tickets(hub); len(list) == 0 {
		t.Fatalf("tickets = %+v; want one for the binder", list)
	}
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-update","args":{"title":"x"},"on":{"book":"n1"}}`, writer); !strings.Contains(got, `"reason":"no-book"`) {
		t.Fatalf("book-update on a binder = %s; want no-book", got)
	}
}

// ブックの外のバインダの中のページの効かないアノテーションは、そのページの warning（W018）になる。中の読めないページは、AI の読む口に出ない
func TestPagesInABinderOutsideBooksAreChecked(t *testing.T) {
	t.Parallel()
	store := entriesStore(t)
	v := versionsOf(t, store)
	if err := store.Apply(storage.Batch{
		Pages: []storage.RowWrite{{ID: "n1c", Body: json.RawMessage(`{"kind":"page","id":"n1c","type":"@matomezu/slide-page:slide","title":"C","paper":"@matomezu/base:a4","orientation":"landscape","items":"bad"}`)}},
		Folders: []storage.RowWrite{{ID: "n1", Base: v["n1"], Body: json.RawMessage(`{"folderRole":"binder","id":"n1","title":"N1","pageType":"@matomezu/slide-page:slide","lineup":[` +
			string(storage.RefOf("page", "n1a")) + `,` + string(storage.RefOf("page", "n1b")) + `,` + string(storage.RefOf("page", "n1c")) + `]}`)}},
		Entries: []storage.EntryPut{{ID: "n1c", Folder: "n1"}},
	}); err != nil {
		t.Fatal(err)
	}
	s, hub := newServerOn(t, Options{}, store)
	if got := warningTexts(hub); !slices.Contains(got, "W018 @matomezu/note: page n1b: annotation c-n1b is a @matomezu/note:note, which is not in the catalog (kept as it is, not used)") {
		t.Fatalf("warnings = %s", strings.Join(got, "\n"))
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/folder?folder=n1", "", ai); strings.Contains(got, "n1c") || !strings.Contains(got, `"id":"n1b"`) {
		t.Fatalf("read_folder n1 = %s; want n1b and no n1c", got)
	}
	if code, body := send(t, "GET", s.URL+"/api/ai/pages/n1c", "", ai); code != 404 {
		t.Fatalf("page n1c = %d %s; want 404", code, body)
	}
}

// AI は、どこかの窓に出ているブックの外のページ・バインダをゴミ箱に入れられない（open-on-screen。隠れているブックスクリーンが開いている物も、それを中に持つフォルダごとも）。出ていなければ入れられる
func TestAICannotTrashAPageOutsideBooksOnAScreen(t *testing.T) {
	t.Parallel()
	s, _ := newServerOn(t, Options{}, entriesStore(t))
	writer := writerAI(t, s.URL)
	a := listen(t, s.URL)
	next(t, a)
	on := func(page string) string {
		return `{"entry":{"kind":"page","id":"` + page + `"},"page":"` + page + `","selection":[],"stage":"s1","stages":[{"id":"s1","entry":{"kind":"page","id":"` + page + `"},"page":"` + page + `"}],"canSplit":true}`
	}
	trash := func(entry string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:entry-trash","args":{"entry":"`+entry+`"}}`, writer)
		return got
	}
	const refused = `{"ok":false,"reason":"open-on-screen"}`
	for i, c := range []struct{ view, opened, entry string }{
		{on("h1"), "h1", "h1"},
		{`{"current":"plain-screen","hidden":` + on("h1") + `}`, "h1", "h1"},
		{on("g1"), "g1", "d2"},
		{`{"entry":{"kind":"binder","id":"n1"},"page":"n1a","selection":[],"stage":"s1","stages":[{"id":"s1","entry":{"kind":"binder","id":"n1"},"page":"n1a"}],"canSplit":true}`, "n1", "n1"},
	} {
		send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+c.view+`,"opened":["`+c.opened+`"],"focused":true,"seq":`+string(rune('1'+i))+`}`, nil)
		if got := trash(c.entry); got != refused {
			t.Fatalf("ai trash of %s under the view %s = %s; want %s", c.entry, c.view, got, refused)
		}
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stage":"s1","stages":[{"id":"s1"}],"canSplit":true},"focused":true,"seq":9}`, nil)
	for _, entry := range []string{"h1", "d2", "n1"} {
		if got := trash(entry); !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("ai trash of %s off the screen = %s", entry, got)
		}
	}
}

// show は、ページだけの頼みを読み分ける: ブックの中のページなら、そのページを持っているブックをそのページで、ブックの外のページならそのページを、
// ブックの外のバインダの中のページなら、そのバインダをそのページで出す。
// 言ったブックのページでない・無いページ・ゴミ箱の中のページは no-page、ブックの外のページ・バインダの印刷プレビューは no-print-preview、何も言わなければ no-book。
// ブックの中のバインダを言った印刷プレビューは、そのバインダを持つブックで出す（バインダは印刷範囲）。印刷プレビューでなければ binder-edit、
// そのブックの中のバインダでなければ no-binder、そのブックのページでなければ no-page
func TestShowReadsAPageAlone(t *testing.T) {
	t.Parallel()
	s, _ := newServerOn(t, Options{}, entriesStore(t))
	auth := showingAI(t, s.URL)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stage":"s1","stages":[{"id":"s1"}],"canSplit":true},"focused":true}`, nil)
	for _, c := range []struct{ body, want string }{
		{`{"page":"h1"}`, `show {"to":"page","page":"h1"}`},
		{`{"page":"g1","stage":"s1"}`, `show {"to":"page","page":"g1","stage":"s1"}`},
		{`{"page":"h1","split":true,"mode":"edit"}`, `show {"to":"page","page":"h1","split":true}`},
		{`{"page":"n1a"}`, `show {"to":"binder","binder":"n1","page":"n1a"}`},
		{`{"page":"n1a","stage":"s1"}`, `show {"to":"binder","binder":"n1","page":"n1a","stage":"s1"}`},
		{`{"page":"p1"}`, `show {"to":"book","book":"b1","page":"p1"}`},
		{`{"page":"s1","mode":"print-preview"}`, `show {"to":"book","book":"b2","page":"s1","mode":"print-preview"}`},
		{`{"book":"b1","page":"p1"}`, `show {"to":"book","book":"b1","page":"p1"}`},
		{`{"book":"b1"}`, `show {"to":"book","book":"b1"}`},
		{`{"binder":"f1","mode":"print-preview"}`, `show {"to":"book","binder":"f1","book":"b2","mode":"print-preview"}`},
		{`{"book":"b2","binder":"f1","page":"s1","mode":"print-preview"}`, `show {"to":"book","binder":"f1","book":"b2","page":"s1","mode":"print-preview"}`},
	} {
		if _, got := send(t, "POST", s.URL+"/api/ai/show", c.body, auth); got != `{"ok":true,"opened":false}` {
			t.Fatalf("show %s = %s", c.body, got)
		}
		if got := next(t, a); got != c.want {
			t.Fatalf("show %s sent %s; want %s", c.body, got, c.want)
		}
	}
	for body, reason := range map[string]string{
		`{}`:                                    "no-book",
		`{"stage":"s1"}`:                        "no-book",
		`{"book":"b1","page":"s1"}`:             "no-page",
		`{"book":"b1","page":"h1"}`:             "no-page",
		`{"page":"none"}`:                       "no-page",
		`{"page":"n1a","mode":"print-preview"}`: "no-print-preview",
		`{"page":"t1"}`:                         "no-page",
		`{"page":"h1","mode":"print-preview"}`:  "no-print-preview",
		`{"page":"h1","stage":"s9"}`:            "no-stage",
		`{"binder":"f1"}`:                       "binder-edit",
		`{"book":"b1","binder":"f1","mode":"print-preview"}`: "no-binder",
		`{"binder":"n1","mode":"print-preview"}`:             "no-binder",
		`{"binder":"none","mode":"print-preview"}`:           "no-binder",
		`{"binder":"f1","page":"p1","mode":"print-preview"}`: "no-page",
	} {
		if _, got := send(t, "POST", s.URL+"/api/ai/show", body, auth); !strings.Contains(got, `"reason":"`+reason+`"`) {
			t.Errorf("show %s = %s; want %s", body, got, reason)
		}
	}
}

// 利用者がブックの外のバインダの設定を直している間（その窓が、バインダの id をバインダの中の物として知らせている）、AI がそのバインダの紙と向きを変えると being-edited で断られる。
// 中のページを直している間は、そのページを消すと断られ、ほかのページを足すのは通る
func TestAICannotChangeABinderOutsideBooksTheUserIsEditing(t *testing.T) {
	t.Parallel()
	store := outsidePageStore(t)
	s, _ := newServerOn(t, Options{}, store)
	writer := writerAI(t, s.URL)
	a := listen(t, s.URL)
	next(t, a)
	perform := func(request string) string {
		_, got := send(t, "POST", s.URL+"/api/ai/perform", request, writer)
		return got
	}
	turn := `{"action":"@matomezu/base:binder-update","args":{"binder":"n1","orientation":"portrait"},"on":{"book":"n1"}}`
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"n1":["n1"]},"seq":1}`, nil)
	if got := perform(turn); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("binder-update while the binder is edited = %s; want being-edited", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"n1a":["n1a"]},"seq":2}`, nil)
	if got := perform(`{"action":"@matomezu/base:page-remove","args":{"page":"n1a"},"on":{"book":"n1"}}`); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("page-remove while the page is edited = %s; want being-edited", got)
	}
	add := `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/slide-page:slide","into":{"binder":"n1"},"title":"C"},"on":{"book":"n1"}}`
	if got := perform(add); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("page-add while another page is edited = %s; want it done", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{},"seq":3}`, nil)
	if got := perform(turn); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("binder-update after the user finished = %s; want it done", got)
	}
}

// AI は page-create で、書庫ホームにブックの外のページを作れる。バインダにまとまるタイプのページは、そのページだけの新しいバインダに入る。作った物は read_folder と read_page で読める
func TestTheAICreatesAPageOutsideBooks(t *testing.T) {
	t.Parallel()
	store := outsidePageStore(t)
	s, hub := newServerOn(t, Options{}, store)
	writer := writerAI(t, s.URL)
	_, drawn := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-create","args":{"folder":"library-home","type":"@matomezu/drawing:drawing","title":"AI の図"}}`, writer)
	drawn = fullIDs(hub, drawn)
	var made struct {
		OK     bool `json:"ok"`
		Result struct {
			Page   string `json:"page"`
			Binder string `json:"binder"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(strings.SplitN(drawn, "\n", 2)[0]), &made); err != nil || !made.OK || made.Result.Page == "" {
		t.Fatalf("page-create in the library home = %s", drawn)
	}
	if row := storedPage(t, store, made.Result.Page); !strings.Contains(string(row.Body), `"title":"AI の図"`) {
		t.Fatalf("stored page = %s; want the new page", row.Body)
	}
	if _, page := send(t, "GET", s.URL+"/api/ai/pages/"+made.Result.Page, "", writer); !strings.Contains(page, `"folder":"library-home"`) {
		t.Fatalf("read_page of the new page = %s; want it in the library home", page)
	}
	_, slide := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-create","args":{"folder":"library-home","type":"@matomezu/slide-page:slide","title":"表紙","into":{"newBinder":"AI の発表"}}}`, writer)
	if err := json.Unmarshal([]byte(strings.SplitN(slide, "\n", 2)[0]), &made); err != nil || !made.OK || made.Result.Binder == "" {
		t.Fatalf("page-create of a slide in the library home = %s", slide)
	}
	if _, folder := send(t, "GET", s.URL+"/api/ai/folder?folder="+made.Result.Binder, "", writer); !strings.Contains(folder, `"title":"表紙"`) {
		t.Fatalf("read_folder of the new binder = %s; want the slide in it", folder)
	}
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-create","args":{"folder":"library-home","type":"@matomezu/drawing:drawing","title":"AI の図"}}`, writer); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("page-create with a taken title = %s; want it refused", got)
	}
}

// ブックの外のバインダでも、AI は read_page でバインダ背景のページを読めず（read_background で読む）、ページが対象のアクションで直せない。
// バインダ背景を入れ替えるには read_background が答えた版が要る（無ければ version-needed、古ければ page-changed）
func TestTheAIReachesABinderBackgroundOutsideBooksOnlyByItsOwnWays(t *testing.T) {
	t.Parallel()
	store := outsidePageStore(t)
	s, _ := newServerOn(t, Options{}, store)
	writer := writerAI(t, s.URL)
	// ページを足すと、バインダ背景のページが添えられる
	add := `{"action":"@matomezu/base:page-add","args":{"type":"@matomezu/slide-page:slide","into":{"binder":"n1"},"title":"C"},"on":{"book":"n1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", add, writer); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("page-add = %s", got)
	}
	code, shown := send(t, "GET", s.URL+"/api/ai/binders/n1/background", "", writer)
	var read struct {
		Page struct {
			ID string `json:"id"`
		} `json:"page"`
		Version int `json:"version"`
	}
	if code != 200 || json.Unmarshal([]byte(shown), &read) != nil || read.Page.ID == "" || !strings.Contains(shown, `"entry":{"kind":"binder","id":"n1"}`) {
		t.Fatalf("background = %d %s", code, shown)
	}
	if code, body := send(t, "GET", s.URL+"/api/ai/pages/"+read.Page.ID, "", writer); code != 404 || !strings.Contains(body, "read_background") {
		t.Fatalf("read_page of the binder background = %d %s", code, body)
	}
	// AI はバインダ背景のページを slide のアクションで直す（形を置くだけなら版は要らない）。ほかのページが対象のアクションは断り、read_background を教える
	place := func(versions string) string {
		request := `{"action":"@matomezu/slide:slide-place","args":{"item":"@matomezu/slide:slide-ellipse","at":{"x":0,"y":0},"w":40,"h":40},"on":{"page":"` + read.Page.ID + `"}` + versions + `}`
		_, got := send(t, "POST", s.URL+"/api/ai/perform", request, writer)
		return got
	}
	if got := place(""); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("slide-place on the binder background = %s", got)
	}
	if got := place(fmt.Sprintf(`,"versions":{%q:%d}`, read.Page.ID, read.Version)); !strings.Contains(got, `"reason":"page-changed"`) || !strings.Contains(got, "read_background") {
		t.Fatalf("slide-place with an old version = %s; want page-changed, telling read_background", got)
	}
	rename := `{"action":"@matomezu/base:page-update","args":{"title":"背景"},"on":{"page":"` + read.Page.ID + `"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", rename, writer); strings.HasPrefix(got, `{"ok":true`) || !strings.Contains(got, "read_background") {
		t.Fatalf("page-update on the binder background = %s; want refused, telling read_background", got)
	}
}

// AI の show は、バインダの id の先頭 8 文字も受け、完全な id に戻して窓に知らせる
func TestShowTakesTheHeadOfABinderID(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	const binder = "f1234567binder"
	putBook(t, store, strings.NewReplacer(`"id":"b2"`, `"id":"b2345678book"`, `"id":"f1"`, `"id":"`+binder+`"`).Replace(slides))
	s, _ := newServerOn(t, Options{}, store)
	auth := showingAI(t, s.URL)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":{"stage":"s1","stages":[{"id":"s1"}],"canSplit":true},"focused":true}`, nil)
	if _, got := send(t, "POST", s.URL+"/api/ai/show", `{"binder":"`+binder[:8]+`","mode":"print-preview"}`, auth); got != `{"ok":true,"opened":false}` {
		t.Fatalf("show by the head of the binder = %s", got)
	}
	if got, want := next(t, a), `show {"to":"book","binder":"`+binder+`","book":"b2345678book","mode":"print-preview"}`; got != want {
		t.Fatalf("show sent %s; want %s", got, want)
	}
}
