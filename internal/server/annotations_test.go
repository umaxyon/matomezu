package server

import (
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// boxed は、箱 a を 1 つ置いたブック b1
const boxed = `{"id":"b1","title":"T","lineup":[{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"a","x":40,"y":40,"item":"@matomezu/box:shape-nest-box","w":64,"h":64,"props":{},"blocks":[{"id":"a-b0","text":"A"}]}]}]}`

// aiRoom は、joinedAIForTest（writerAI）の AI が入るワークルームの id。伝言とマークの送り先に使う
const aiRoom = "e2e-room"

// withoutColors は、read_page の答え body から描いた色（colors。値はエンジンのテストで確かめる）を除いた物と、colors が在ったか
func withoutColors(t *testing.T, body string) (string, bool) {
	t.Helper()
	var answer map[string]json.RawMessage
	if err := json.Unmarshal([]byte(body), &answer); err != nil {
		return body, false
	}
	_, had := answer["colors"]
	delete(answer, "colors")
	out, err := json.Marshal(answer)
	if err != nil {
		t.Fatal(err)
	}
	return string(out), had
}

// putRoom は、ワークルーム room のレコードを置き場所 store に置く（常駐を立てる前に、そこを送り先にしたアノテーションを置くテストの用意）
func putRoom(t *testing.T, store storage.Storage, room string) {
	t.Helper()
	body := `{"id":"` + room + `","name":"` + room + `","bird":"inko","createdAt":"2026-11-01T00:00:00.000Z"}`
	if err := store.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: workroomKind, ID: room, Body: json.RawMessage(body), Keys: map[string]any{"name": room, "createdAt": "2026-11-01T00:00:00.000Z"}}}}); err != nil {
		t.Fatal(err)
	}
}

// アノテーションのアクションは、変わったアノテーションを書いて知らせ（annotations）、/api/data にも出る。ブックを消すと一緒に消える
func TestAnnotationsAreKeptApartFromTheBook(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+boxed+`,"base":0}`, nil)
	writerAI(t, s.URL)
	a := listen(t, s.URL)
	next(t, a)
	perform := func(action, args, on string) string {
		_, got := postPerform(t, s.URL, `{"action":"@matomezu/base:`+action+`","args":`+args+on+`,"lang":"ja","ids":["c1"],"now":"2026-11-01T00:00:00.000Z"}`)
		return got
	}
	if got := perform("note-add", `{"workroom":"`+aiRoom+`","anchors":["a"],"text":"x","removeOnRead":false}`, `,"on":{"page":"p1"}`); got != `{"ok":true,"result":{"note":"c1"}}` {
		t.Fatalf("note-add = %s", got)
	}
	if got := next(t, a); !strings.HasPrefix(got, `changed {`) || !strings.Contains(got, `"annotations":{"p1":[{"id":"c1","annotation":"@matomezu/base:note","anchors":["a"]`) {
		t.Fatalf("event = %s", got)
	}
	if _, data := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(data, `"annotations":{"p1":[{"id":"c1"`) {
		t.Fatalf("data = %s", data)
	}
	perform("entry-trash", `{"entry":"b1"}`, "")
	// ゴミ箱のブックのページは、AI に見せない（ページの id だけで読んでも）
	if code, _ := send(t, "GET", s.URL+"/api/ai/pages/p1", "", map[string]string{"Authorization": "Bearer secret"}); code != 404 {
		t.Fatalf("read_page of a page in the trash = %d", code)
	}
	perform("entry-purge", `{"entries":["b1"]}`, "")
	if _, data := send(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(data, `"annotations":{}`) {
		t.Fatalf("data after purge = %s", data)
	}
}

// 種類の無いアノテーションは warning の一覧に持ち、利用者がプラグインを外すと、そのプラグインが足した種類のアノテーションを消す（ほかの種類は残す）
func TestDroppingAPluginsAnnotations(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	list := `[{"id":"c1","annotation":"@ex/notes:sticky","anchors":["a"],"props":{}},{"id":"c2","annotation":"@ex/notesx:sticky","anchors":["a"],"props":{}}]`
	putBook(t, store, boxed)
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(list)}}}); err != nil {
		t.Fatal(err)
	}
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	// 種類の無いアノテーションは、消さずに warning（W018）として一覧に持つ
	if got := strings.Join(h.Warnings(), "\n"); strings.Count(got, "W018") != 2 {
		t.Fatalf("warnings = %s", got)
	}
	if err := h.dropAnnotationsOf("@ex/notes"); err != nil {
		t.Fatal(err)
	}
	kept, err := store.Annotations()
	if err != nil {
		t.Fatal(err)
	}
	if got := string(kept["p1"]); got != `[{"id":"c2","annotation":"@ex/notesx:sticky","anchors":["a"],"props":{}}]` {
		t.Fatalf("kept = %s", got)
	}
	if err := h.dropAnnotationsOf("@ex/notesx"); err != nil {
		t.Fatal(err)
	}
	if kept, _ := store.Annotations(); len(kept) != 0 || len(h.annotations) != 0 || len(h.Warnings()) != 0 {
		t.Fatalf("after dropping all = %v %v %v", kept, h.annotations, h.Warnings())
	}
}

// AI の読む口: read_book・read_page は形の描いた位置と大きさ（placed）と、アノテーションを、立つ物のページと AI の応えを待っているかを添えて返し、
// list_books は待つ数を、awaiting は待つ物の全部を返す。AI が既読にすると待たなくなる
func TestAIReadsAnnotations(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+boxed+`,"base":0}`, nil)
	ai := writerAI(t, s.URL)
	hook := map[string]string{"Authorization": "Bearer secret"} // 待つ物の一覧はフックが聞く。会話のセッションで AI を決める
	postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+aiRoom+`","anchors":["a"],"text":"x","removeOnRead":false},"on":{"page":"p1"},"lang":"ja","ids":["c1"],"now":"2026-11-02T00:00:00.000Z"}`)
	waiting := `{"id":"c1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + aiRoom + `","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false},"page":"p1","awaits":true,"workroom":"` + aiRoom + `"}`
	if _, got := send(t, "GET", s.URL+"/api/ai/books/b1", "", ai); !strings.Contains(got, `"annotations":[`+waiting+`]`) {
		t.Fatalf("read_book = %s", got)
	}
	// read_folder は、応えを待つ物の在るブックの行に、その数を添える
	if _, got := send(t, "GET", s.URL+"/api/ai/folder", "", ai); !strings.Contains(got, `{"kind":"book","id":"b1","title":"T","awaiting":1}`) {
		t.Fatalf("read_folder = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/pages/p1", "", ai); !strings.HasPrefix(got, `{"annotations":[`+waiting+`],"colors":{`) ||
		!strings.Contains(got, `,"entry":{"kind":"book","id":"b1"},"folder":"b1","page":{"kind":"page","id":"p1"`) {
		t.Fatalf("read_page = %s", got)
	}
	// 形の描いた位置と大きさ（placed）と、文字が全部は出ない物（truncated）も添える
	if _, got := send(t, "GET", s.URL+"/api/ai/books/b1", "", ai); !strings.Contains(got, `"placed":{"p1":[{"id":"a","x":40,"y":40,"w":64,"h":64}]}`) {
		t.Fatalf("read_book placed = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/pages/p1", "", ai); !strings.HasSuffix(got, `"placed":[{"id":"a","x":40,"y":40,"w":64,"h":64}],"truncated":[],"version":1}`) {
		t.Fatalf("read_page placed = %s", got)
	}
	if code, _ := send(t, "GET", s.URL+"/api/ai/pages/nothing", "", ai); code != 404 {
		t.Fatalf("read_page of no page = %d", code)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books", "", ai); !strings.Contains(got, `"version":1,"awaiting":1}`) {
		t.Fatalf("list_books = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/awaiting?session="+ai[aiwire.ParticipantHeader], "", hook); got != `{"awaiting":[{"entry":{"kind":"book","id":"b1"},"title":"T","annotation":`+waiting+`,"brief":"x"}],"failed":[],"removed":[],"undone":[]}` {
		t.Fatalf("awaiting = %s", got)
	}
	send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:note-read","args":{"note":"c1"},"on":{"page":"p1"}}`, ai)
	if _, got := send(t, "GET", s.URL+"/api/ai/awaiting?session="+ai[aiwire.ParticipantHeader], "", hook); got != `{"awaiting":[],"failed":[],"removed":[],"undone":[]}` {
		t.Fatalf("awaiting after read = %s", got)
	}
}

// 利用者が窓で開いて直している伝言は、AI が読んだと知らせても変わらず（being-edited）、付いた物を消しても伝言ごと残る。閉じたら読める
func TestAICannotReadANoteTheUserIsEditing(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+boxed+`,"base":0}`, nil)
	ai := writerAI(t, s.URL)
	a := listen(t, s.URL)
	next(t, a)
	postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+aiRoom+`","anchors":["a"],"text":"x","removeOnRead":false},"on":{"page":"p1"},"lang":"ja","ids":["c1"],"now":"2026-11-02T00:00:00.000Z"}`)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"p1":["c1"]},"seq":1}`, nil)
	read := `{"action":"@matomezu/base:note-read","args":{"note":"c1"},"on":{"page":"p1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, ai); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("note-read while editing = %s", got)
	}
	remove := `{"action":"@matomezu/paper:item-remove","args":{"items":["a"]},"on":{"page":"p1"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", remove, ai); got != `{"ok":false,"reason":"being-edited"}` {
		t.Fatalf("removing the noted thing while editing = %s", got)
	}
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"seq":2}`, nil)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, ai); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("note-read after closing = %s", got)
	}
}

// ブックを消すと、そのブックの効かないアノテーションの warning も一覧から外れる
func TestTrashingABookTakesItsAnnotationWarnings(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	putBook(t, store, boxed)
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(`[{"id":"c1","annotation":"@ex/notes:sticky","anchors":["a"],"props":{}}]`)}}}); err != nil {
		t.Fatal(err)
	}
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(h.Warnings(), "\n"); !strings.Contains(got, "W018") {
		t.Fatalf("warnings before = %s", got)
	}
	// ゴミ箱に入れた時点で、そのブックのページのアノテーションは消え、warning も外れる
	if done, err := h.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/base:entry-trash", Args: json.RawMessage(`{"entry":"b1"}`)}}}); err != nil || !done.OK {
		t.Fatalf("entry-trash = %+v, %v", done, err)
	}
	if got := strings.Join(h.Warnings(), "\n"); strings.Contains(got, "W018") {
		t.Fatalf("warnings after the trash = %s", got)
	}
	if kept, _ := store.Annotations(); len(kept) != 0 {
		t.Fatalf("annotations after the trash = %v", kept)
	}
}

// 利用者トリガートークがあると（Talked）、読まれた伝言に会話の時点が付き、期限が過ぎたら時間で消え（Expire）、保存からも消える。
// 窓で利用者が直している伝言は、期限が過ぎても消さない（期限の境目は core の unexpired のテストが見る）
func TestTalkStartsNoteExpiry(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	putBook(t, store, boxed)
	putRoom(t, store, "r1")
	const list = `[{"id":"c1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"r1","text":"x","bubble":true,"addedAt":"2026-11-05T00:00:00.000Z","removeOnRead":false,"readAt":"2026-11-05T00:01:00.000Z"}},` +
		`{"id":"c2","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"r1","text":"y","bubble":true,"addedAt":"2026-11-05T00:00:00.000Z","removeOnRead":false}}]`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(list)}}}); err != nil {
		t.Fatal(err)
	}
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	talked := time.Date(2026, 11, 5, 1, 0, 0, 0, time.UTC)
	if err := h.Talked(talked, "r1"); err != nil {
		t.Fatal(err)
	}
	ids := func() string {
		var got []struct {
			ID    string `json:"id"`
			Props struct {
				TalkedAt string `json:"talkedAt"`
			} `json:"props"`
		}
		_ = json.Unmarshal(h.annotations["p1"], &got)
		out := []string{}
		for _, a := range got {
			out = append(out, a.ID+":"+a.Props.TalkedAt)
		}
		return strings.Join(out, " ")
	}
	if got := ids(); got != "c1:2026-11-05T01:00:00.000Z c2:" {
		t.Fatalf("after talking = %s", got)
	}
	// 窓で直している間は消さない
	c := h.Join("")
	h.SetView(c.id, json.RawMessage(`{}`), Locks{Edit: map[string][]string{"p1": {"c1"}}}, true, 1)
	if err := h.Expire(talked.Add(3 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := ids(); got != "c1:2026-11-05T01:00:00.000Z c2:" {
		t.Fatalf("while editing = %s", got)
	}
	h.Leave(c.conn)
	if err := h.Expire(talked.Add(3 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := ids(); got != "c2:" {
		t.Fatalf("after the expiry = %s", got)
	}
	if kept, _ := store.Annotations(); strings.Contains(string(kept["p1"]), `"c1"`) {
		t.Fatalf("stored = %s", kept["p1"])
	}
}

// perform の待つ秒数（timeoutSec）は 1 から 60 まで。範囲の外はエンジンで断る
func TestAIPerformRefusesATimeoutOutOfRange(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+boxed+`,"base":0}`, nil)
	ai := writerAI(t, s.URL)
	_, got := send(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-update","args":{"title":"x"},"on":{"book":"b1"},"timeoutSec":61}`, ai)
	if !strings.Contains(got, `"reason":"bad-args"`) || !strings.Contains(got, "timeoutSec must be 1 to 60") {
		t.Fatalf("timeoutSec 61 = %s", got)
	}
}

// ブックの外のページの効かないアノテーションも warning になり（文の主語はページ）、そのページをゴミ箱に入れるとアノテーションごと消えて warning も外れる
func TestAnnotationWarningsOfAPageOutsideBooks(t *testing.T) {
	t.Parallel()
	store := outsidePageStore(t)
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	const line = "W018 @matomezu/note: page g1: annotation c-g1 is a @matomezu/note:note, which is not in the catalog (kept as it is, not used)"
	if got := h.Warnings(); !slices.Contains(got, line) {
		t.Fatalf("warnings = %s; want %s", strings.Join(got, "\n"), line)
	}
	if done, err := h.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/base:entry-trash", Args: json.RawMessage(`{"entry":"g1"}`)}}}); err != nil || !done.OK {
		t.Fatalf("entry-trash = %+v, %v", done, err)
	}
	if got := h.Warnings(); slices.Contains(got, line) {
		t.Fatalf("warnings after the trash = %s", strings.Join(got, "\n"))
	}
	if kept := storedAnnotations(t, store, "g1"); kept != "" && kept != "[]" {
		t.Fatalf("annotations of g1 after the trash = %s", kept)
	}
}

// 読めるが機能台帳に無い物を持つブックの外のページは、ページごとに warning（W007）になり、read_folder のその行に付く（ブックの外のバインダの中のページも、バインダを読んだ行に）。
// 名前を変えると行が直り、ゴミ箱に入れると外れ、戻すとまた出る
func TestAPageOutsideBooksWithMissingThingsIsWarned(t *testing.T) {
	t.Parallel()
	store := entriesStore(t)
	strange := strings.Replace(outsideH1, `"items":[`, `"items":[{"id":"z","item":"@foo/stars:star","x":0,"y":0,"w":10,"h":10},`, 1)
	if strange == outsideH1 {
		t.Fatal("outsideH1 has no items to add to")
	}
	slide := `{"kind":"page","id":"n1a","type":"@matomezu/slide-page:slide","title":"A","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"z","item":"@foo/stars:star","x":0,"y":0,"w":10,"h":10}]}`
	if err := store.Apply(storage.Batch{Pages: []storage.RowWrite{
		{ID: "h1", Base: storedPage(t, store, "h1").Version, Body: json.RawMessage(strange)},
		{ID: "n1a", Base: storedPage(t, store, "n1a").Version, Body: json.RawMessage(slide)},
	}}); err != nil {
		t.Fatal(err)
	}
	s, hub := newServerOn(t, Options{}, store)
	line := func(title string) string {
		return "W007 @foo/stars: page h1 (" + title + "): it has @foo/stars:star, not in the catalog (kept as they are)"
	}
	const inBinder = "W007 @foo/stars: page n1a (A): it has @foo/stars:star, not in the catalog (kept as they are)"
	if got := hub.Warnings(); !slices.Contains(got, line("H1")) || !slices.Contains(got, inBinder) {
		t.Fatalf("warnings = %s", strings.Join(got, "\n"))
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/folder?folder=n1", "", ai); !strings.Contains(got, `"id":"n1a","title":"A","type":"@matomezu/slide-page:slide","warning":"`+inBinder+`"`) {
		t.Fatalf("read_folder n1 = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/folder", "", ai); !strings.Contains(got, `"id":"h1","title":"H1","type":"@matomezu/drawing:drawing","warning":"`+line("H1")+`"`) {
		t.Fatalf("read_folder = %s", got)
	}
	do := func(action, args string) {
		t.Helper()
		if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{{Action: action, Args: json.RawMessage(args)}}}); err != nil || !done.OK {
			t.Fatalf("%s = %+v, %v", action, done, err)
		}
	}
	do("@matomezu/base:entry-rename", `{"entry":"h1","title":"改"}`)
	if got := hub.Warnings(); !slices.Contains(got, line("改")) || slices.Contains(got, line("H1")) {
		t.Fatalf("warnings after the rename = %s", strings.Join(got, "\n"))
	}
	do("@matomezu/base:entry-trash", `{"entry":"h1"}`)
	if got := strings.Join(hub.Warnings(), "\n"); strings.Contains(got, "page h1") {
		t.Fatalf("warnings after the trash = %s", got)
	}
	do("@matomezu/base:entry-restore", `{"entry":"h1"}`)
	if got := hub.Warnings(); !slices.Contains(got, line("改")) {
		t.Fatalf("warnings after the restore = %s", strings.Join(got, "\n"))
	}
}

// ゴミ箱から戻した物の中のページは、戻した時点で確かめる: フォルダの中のブックの外のページの W007 と、ゴミ箱の中に残っていた効かないアノテーションの W018
func TestRestoredPagesAreChecked(t *testing.T) {
	t.Parallel()
	store := entriesStore(t)
	strange := `{"kind":"page","id":"dt1","type":"@matomezu/drawing:drawing","title":"DT1","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"z","item":"@foo/stars:star","x":0,"y":0,"w":10,"h":10}]}`
	if err := store.Apply(storage.Batch{Pages: []storage.RowWrite{{ID: "dt1", Base: storedPage(t, store, "dt1").Version, Body: json.RawMessage(strange)}}}); err != nil {
		t.Fatal(err)
	}
	_, hub := newServerOn(t, Options{}, store)
	if got := strings.Join(hub.Warnings(), "\n"); strings.Contains(got, "page dt1") || strings.Contains(got, "page t1") {
		t.Fatalf("warnings in the trash = %s", got)
	}
	for _, entry := range []string{"dt", "t1"} {
		if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/base:entry-restore", Args: json.RawMessage(`{"entry":"` + entry + `"}`)}}}); err != nil || !done.OK {
			t.Fatalf("entry-restore %s = %+v, %v", entry, done, err)
		}
	}
	got := hub.Warnings()
	for _, want := range []string{
		"W007 @foo/stars: page dt1 (DT1): it has @foo/stars:star, not in the catalog (kept as they are)",
		"W018 @matomezu/note: page t1: annotation c-t1 is a @matomezu/note:note, which is not in the catalog (kept as it is, not used)",
	} {
		if !slices.Contains(got, want) {
			t.Fatalf("warnings after the restore = %s; want %s", strings.Join(got, "\n"), want)
		}
	}
}

// 効かないアノテーションが消え、ほかのアノテーションが残ったページの warning は、その時点で外れる
func TestAnnotationWarningGoesWithTheAnnotation(t *testing.T) {
	t.Parallel()
	store := entriesStore(t)
	putRoom(t, store, aiRoom)
	two := strings.Replace(outsideH1, `"items":[`, `"items":[{"id":"b","x":140,"y":40,"item":"@matomezu/box:shape-nest-box","w":64,"h":64,"props":{},"blocks":[{"id":"b-b0","text":"B"}]},`, 1)
	list := `[{"id":"c1","annotation":"@ex/notes:sticky","anchors":["b"],"props":{}},` + outsideH1Note + `]`
	if err := store.Apply(storage.Batch{
		Pages:       []storage.RowWrite{{ID: "h1", Base: storedPage(t, store, "h1").Version, Body: json.RawMessage(two)}},
		Annotations: []storage.PageBody{{Page: "h1", Body: json.RawMessage(list)}},
	}); err != nil {
		t.Fatal(err)
	}
	_, hub := newServerOn(t, Options{}, store)
	if got := strings.Join(hub.Warnings(), "\n"); !strings.Contains(got, "page h1: annotation c1") {
		t.Fatalf("warnings before = %s", got)
	}
	remove := engine.BulkAction{Action: "@matomezu/paper:item-remove", Args: json.RawMessage(`{"items":["b"]}`), On: &engine.On{Page: "h1"}}
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{remove}}); err != nil || !done.OK {
		t.Fatalf("item-remove = %+v, %v", done, err)
	}
	if got := strings.Join(hub.Warnings(), "\n"); strings.Contains(got, "page h1: annotation") {
		t.Fatalf("warnings after the item went = %s", got)
	}
	if kept := storedAnnotations(t, store, "h1"); !strings.Contains(kept, `"c-h1"`) || strings.Contains(kept, `"c1"`) {
		t.Fatalf("annotations of h1 = %s", kept)
	}
}

// ゴミ箱の中のブックの warning は出さず、戻すとまた出る
func TestWarningsOfABookInTheTrashAreNotTold(t *testing.T) {
	t.Parallel()
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	strange := strings.Replace(boxed, `"items":[`, `"items":[{"id":"z","item":"@foo/stars:star","x":0,"y":0,"w":10,"h":10},`, 1)
	if strange == boxed {
		t.Fatal("boxed has no items to add to")
	}
	putBook(t, store, strange)
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	const line = "W007 @foo/stars: book b1 (T): it has @foo/stars:star, not in the catalog (kept as they are)"
	for _, step := range []struct {
		action string
		want   bool
	}{{"", true}, {"@matomezu/base:entry-trash", false}, {"@matomezu/base:entry-restore", true}} {
		if step.action != "" {
			if done, err := h.Perform(Perform{Actions: []engine.BulkAction{{Action: step.action, Args: json.RawMessage(`{"entry":"b1"}`)}}}); err != nil || !done.OK {
				t.Fatalf("%s = %+v, %v", step.action, done, err)
			}
		}
		if got := h.Warnings(); slices.Contains(got, line) != step.want {
			t.Fatalf("warnings after %q = %s", step.action, strings.Join(got, "\n"))
		}
	}
}

// フォルダの中のブックの warning は read_folder のその行に付き、フォルダごとゴミ箱に入れると出なくなり、戻すとまた出る
func TestWarningOfABookInAFolder(t *testing.T) {
	t.Parallel()
	store := entriesStore(t)
	strange := `{"kind":"page","id":"p1","type":"@matomezu/drawing:drawing","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[{"id":"z","item":"@foo/stars:star","x":0,"y":0,"w":10,"h":10}]}`
	if err := store.Apply(storage.Batch{Pages: []storage.RowWrite{{ID: "p1", Base: storedPage(t, store, "p1").Version, Body: json.RawMessage(strange)}}}); err != nil {
		t.Fatal(err)
	}
	s, hub := newServerOn(t, Options{}, store)
	const line = "W007 @foo/stars: book b1 (T): it has @foo/stars:star, not in the catalog (kept as they are)"
	if _, got := send(t, "GET", s.URL+"/api/ai/folder?folder=d1", "", ai); !strings.Contains(got, `"warning":"`+line+`"`) {
		t.Fatalf("read_folder = %s", got)
	}
	for _, step := range []struct {
		action string
		want   bool
	}{{"", true}, {"@matomezu/base:entry-trash", false}, {"@matomezu/base:entry-restore", true}} {
		if step.action != "" {
			if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{{Action: step.action, Args: json.RawMessage(`{"entry":"d1"}`)}}}); err != nil || !done.OK {
				t.Fatalf("%s = %+v, %v", step.action, done, err)
			}
		}
		if got := hub.Warnings(); slices.Contains(got, line) != step.want {
			t.Fatalf("warnings after %q = %s", step.action, strings.Join(got, "\n"))
		}
	}
}

// workroomOf は、参加者 participant の入っているワークルームの id
func workroomOf(h *Hub, participant string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.actorOfParticipantHeld(participant).Workroom
}

// heldAnnotations は、常駐が持つページ page のアノテーションの id（並びの順）
func heldAnnotations(h *Hub, page string) []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	var list []struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(h.annotations[page], &list)
	out := []string{}
	for _, a := range list {
		out = append(out, a.ID)
	}
	return out
}

// ワークルームを消すと、同じ書き込みで、そのワークルームを送り先に持つ伝言とマークが、書き込みに無いページ（ほかのブックのページ・読めない物のフォルダの中のページ）からも消え、
// 保存からも消えて窓に知らせる。ほかのワークルームを送り先に持つ物は残る
func TestRemovingAWorkroomRemovesTheAnnotationsSentToIt(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putBook(t, store, `{"id":"b2","title":"U","lineup":[{"kind":"page","id":"u1","type":"@foo/stamps:board","title":"Stamps","paper":"@matomezu/base:a4","orientation":"landscape","stamps":[1]}]}`)
	putRoom(t, store, "r1")
	putRoom(t, store, "r2")
	note := func(id, room string) string {
		return `{"id":"` + id + `","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + room + `","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false}}`
	}
	mark := `{"id":"m1","annotation":"@matomezu/base:mark","anchors":["a"],"props":{"workroom":"r1","addedAt":"2026-11-02T00:00:00.000Z"}}`
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{
		{Page: "p1", Body: json.RawMessage(`[` + note("c1", "r1") + `,` + mark + `,` + note("c2", "r2") + `]`)},
		{Page: "u1", Body: json.RawMessage(`[` + note("c3", "r1") + `]`)},
	}}); err != nil {
		t.Fatal(err)
	}
	s, hub := joinWorld(t, store)
	hub.mu.Lock()
	unreadable := hub.inUnreadable("u1")
	hub.mu.Unlock()
	if !unreadable || !slices.Equal(heldAnnotations(hub, "u1"), []string{"c3"}) || !slices.Equal(heldAnnotations(hub, "p1"), []string{"c1", "m1", "c2"}) {
		t.Fatalf("before: u1 in the unreadable folder %v, u1 %v, p1 %v", unreadable, heldAnnotations(hub, "u1"), heldAnnotations(hub, "p1"))
	}
	a := listen(t, s.URL)
	next(t, a)
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:workroom-remove","args":{},"on":{"record":"r1"},"lang":"ja","client":"c1"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("workroom-remove = %s", got)
	}
	if l := nextChanged(t, a); !strings.Contains(l, `"annotations":{`) || !strings.Contains(l, `"p1":[{"id":"c2"`) || !strings.Contains(l, `"u1":[]`) || strings.Contains(l, `"id":"c1"`) || strings.Contains(l, `"id":"m1"`) {
		t.Fatalf("changed = %s; want p1 with c2 only and u1 empty", l)
	}
	if got, other := heldAnnotations(hub, "p1"), heldAnnotations(hub, "u1"); !slices.Equal(got, []string{"c2"}) || len(other) != 0 {
		t.Fatalf("after: p1 %v, u1 %v", got, other)
	}
	kept, err := store.Annotations()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(kept["p1"]), `"c2"`) || strings.Contains(string(kept["p1"]), `"c1"`) || strings.Contains(string(kept["p1"]), `"m1"`) || strings.Contains(string(kept["u1"]), `"c3"`) {
		t.Fatalf("stored = %s", kept)
	}
}

// 利用者が直している伝言（編集ロック）があっても、そのワークルームを消すのは断らず、開いている伝言ごと消す
func TestRemovingAWorkroomRemovesTheNoteTheUserIsEditing(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putRoom(t, store, "r1")
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(`[{"id":"c1","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"r1","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false}}]`)}}}); err != nil {
		t.Fatal(err)
	}
	s, hub := joinWorld(t, store)
	a := listen(t, s.URL)
	next(t, a)
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"editLocks":{"p1":["c1"]},"seq":1}`, nil)
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:workroom-remove","args":{},"on":{"record":"r1"},"lang":"ja","client":"c1"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("workroom-remove while editing = %s", got)
	}
	if got := heldAnnotations(hub, "p1"); len(got) != 0 {
		t.Fatalf("after: p1 %v; want the edited note removed too", got)
	}
}

// AI の応えを待つ物（read_folder の行の awaiting）は、その AI のワークルームを送り先に持つ伝言とマークだけを数える
func TestAIAwaitsOnlyWhatIsSentToItsWorkroom(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	ra, rb := workroomOf(hub, a), workroomOf(hub, b)
	for _, step := range []string{
		`{"action":"@matomezu/base:note-add","args":{"workroom":"` + ra + `","anchors":["a"],"text":"x","removeOnRead":false},"on":{"page":"p1"},"lang":"ja","ids":["c1"],"client":"c1"}`,
		`{"action":"@matomezu/base:note-add","args":{"workroom":"` + rb + `","anchors":["a"],"text":"y","removeOnRead":false},"on":{"page":"p1"},"lang":"ja","ids":["c2"],"client":"c1"}`,
		`{"action":"@matomezu/base:mark-add","args":{"workroom":"` + rb + `","anchors":["a"]},"on":{"page":"p1"},"lang":"ja","ids":["m1"],"client":"c1"}`,
	} {
		if _, got := postPerform(t, s.URL, step); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("%s = %s", step, got)
		}
	}
	for who, want := range map[string]string{a: `{"kind":"book","id":"b1","title":"T","awaiting":1}`, b: `{"kind":"book","id":"b1","title":"T","awaiting":2}`} {
		if got, _ := call(t, "GET", s.URL+"/api/ai/folder", "", map[string]string{aiwire.ParticipantHeader: who}); !strings.Contains(got, want) {
			t.Fatalf("read_folder for %s = %s; want %s", who, got, want)
		}
	}
}

// 利用者トリガートークは、話した AI のワークルームを送り先に持つ読まれた伝言だけ、期限を数え始める（ほかのワークルーム宛ての読まれた伝言には会話の時点を付けない）
func TestTalkStartsTheExpiryOfNotesSentToTheTalkedWorkroom(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putRoom(t, store, "r1")
	putRoom(t, store, "r2")
	read := func(id, room string) string {
		return `{"id":"` + id + `","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + room + `","text":"x","bubble":true,"addedAt":"2026-11-05T00:00:00.000Z","removeOnRead":false,"readAt":"2026-11-05T00:01:00.000Z"}}`
	}
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(`[` + read("c1", "r1") + `,` + read("c2", "r2") + `]`)}}}); err != nil {
		t.Fatal(err)
	}
	eng, err := engine.New()
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHub(store, eng)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.Talked(time.Date(2026, 11, 5, 1, 0, 0, 0, time.UTC), "r1"); err != nil {
		t.Fatal(err)
	}
	var got []struct {
		ID    string `json:"id"`
		Props struct {
			TalkedAt string `json:"talkedAt"`
		} `json:"props"`
	}
	_ = json.Unmarshal(h.annotations["p1"], &got)
	out := []string{}
	for _, a := range got {
		out = append(out, a.ID+":"+a.Props.TalkedAt)
	}
	if s := strings.Join(out, " "); s != "c1:2026-11-05T01:00:00.000Z c2:" {
		t.Fatalf("after talking = %s", s)
	}
}
