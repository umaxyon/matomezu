package server

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ブックそのものに付いた伝言: 置き場所に書いて窓に知らせ、送り先の AI には待つ物の行・list_books の数・read_book の bookAnnotations に出て、
// AI は on.book で読んだことにできる（窓で直している間は断る）。期限で消え（直している間は消さない）、ブックをゴミ箱に入れると消える
func TestTheAIAnswersANoteOnABook(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	store, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	putBook(t, store, boxed)
	store.Close()
	hub, s := hubAt(t, path)
	header := joinedAI(t, s)
	room := hub.workroomOfParticipant(header[aiwire.ParticipantHeader])
	if room == noWorkroom {
		t.Fatal("the AI is in no workroom")
	}
	c := hub.Join("")
	changed := watchEvents(hub, "changed")
	add := `{"workroom":"` + room + `","anchors":["b1"],"text":"見て","removeOnRead":false}`
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:note-add", add, &engine.On{Book: "b1"}, "n1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("note = %+v, %v", done, err)
	}
	if all, _ := hub.store.BookAnnotations(); len(all) != 1 {
		t.Fatalf("stored = %v", all)
	}
	if got := strings.Join(changed(), "\n"); !strings.Contains(got, `"bookAnnotations":{"b1":[{"id":"n1"`) {
		t.Fatalf("changed = %s", got)
	}
	awaiting := func() string {
		_, got := send(t, "GET", s.URL+"/api/ai/awaiting?session=JS", "", ai)
		return got
	}
	if got := awaiting(); !strings.Contains(got, `"entry":{"kind":"book","id":"b1"}`) || !strings.Contains(got, `"book":"b1"`) {
		t.Fatalf("awaiting = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books", "", header); !strings.Contains(got, `"awaiting":1`) {
		t.Fatalf("list_books = %s", got)
	}
	if _, got := send(t, "GET", s.URL+"/api/ai/books/b1", "", header); !strings.Contains(got, `"bookAnnotations":[{"id":"n1"`) {
		t.Fatalf("read_book = %s", got)
	}
	read := `{"action":"@matomezu/base:note-read","args":{"note":"n1"},"on":{"book":"b1"}}`
	editing := hub.Join("")
	lock := Locks{BookNotes: map[string][]string{"b1": {"n1"}}}
	hub.SetView(editing.id, json.RawMessage(`{}`), lock, true, 1)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, header); !strings.Contains(got, `"reason":"being-edited"`) {
		t.Fatalf("note-read while editing = %s", got)
	}
	hub.SetView(editing.id, json.RawMessage(`{}`), Locks{}, true, 2)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, header); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-read = %s", got)
	}
	if got := awaiting(); strings.Contains(got, `"book":"b1"`) {
		t.Fatalf("after reading, awaiting = %s", got)
	}
	held := func() int {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		var now []struct{ ID string }
		_ = json.Unmarshal(hub.bookNotes["b1"], &now)
		return len(now)
	}
	// 読まれたあとに話しかけると期限が数え始まり、過ぎると消える。窓で直している間は消さない
	talked := time.Now()
	if err := hub.Talked(talked, room); err != nil {
		t.Fatal(err)
	}
	hub.SetView(editing.id, json.RawMessage(`{}`), lock, true, 3)
	if err := hub.Expire(talked.Add(400 * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := held(); got != 1 {
		t.Fatalf("while editing, notes = %d", got)
	}
	hub.SetView(editing.id, json.RawMessage(`{}`), Locks{}, true, 4)
	if err := hub.Expire(talked.Add(400 * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := held(); got != 0 {
		t.Fatalf("after the expiry, notes = %d", got)
	}
	// ブックをゴミ箱に入れると、そのブックの伝言は同じ書き込みで消える
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:note-add", add, &engine.On{Book: "b1"}, "n2"),
	}, Client: c.id, Seq: 2}); err != nil || !done.OK {
		t.Fatalf("second note = %+v, %v", done, err)
	}
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/base:entry-trash", Args: json.RawMessage(`{"entry":"b1"}`)}}}); err != nil || !done.OK {
		t.Fatalf("entry-trash = %+v, %v", done, err)
	}
	if got := held(); got != 0 {
		t.Fatalf("after trashing, notes = %d", got)
	}
	if all, _ := hub.store.BookAnnotations(); len(all) != 0 {
		t.Fatalf("stored after trashing = %v", all)
	}
}
