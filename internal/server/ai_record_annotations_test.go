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

// レコードに付いた伝言: 送り先の AI には、話しかけたときの待つ物の行にレコードとして出て、AI は on.record と on.subject で読んだことにでき、そうすると行から消える
func TestTheAIAnswersANoteOnARecord(t *testing.T) {
	t.Parallel()
	hub, s := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	header := joinedAI(t, s)
	room := hub.workroomOfParticipant(header[aiwire.ParticipantHeader])
	if room == noWorkroom {
		t.Fatal("the AI is in no workroom")
	}
	c := hub.Join("")
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:project-add", `{"name":"P","prefix":"P-"}`, nil, "p1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("project = %+v, %v", done, err)
	}
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:ticket-add", `{"project":"p1","name":"widget","lane":"unsorted"}`, nil, "t1"),
	}, Client: c.id, Seq: 2}); err != nil || !done.OK {
		t.Fatalf("ticket = %+v, %v", done, err)
	}
	changed := watchEvents(hub, "changed")
	add := `{"workroom":"` + room + `","anchors":["t1"],"text":"見て","removeOnRead":false}`
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:note-add", add, &engine.On{Record: "t1", Subject: "@matomezu/taskboard:ticket"}, "n1"),
	}, Client: c.id, Seq: 3})
	if err != nil || !done.OK {
		t.Fatalf("note = %+v, %v", done, err)
	}
	// 伝言だけが変わる書き込みも、置き場所に書き、ほかの窓に知らせる
	if all, _ := hub.store.RecordAnnotations(); len(all) != 1 {
		t.Fatalf("stored = %v", all)
	}
	if got := strings.Join(changed(), "\n"); !strings.Contains(got, `"recordAnnotations":[{"subject":"@matomezu/taskboard:ticket","id":"t1"`) {
		t.Fatalf("changed = %s", got)
	}
	awaiting := func() string {
		_, got := send(t, "GET", s.URL+"/api/ai/awaiting?session=JS", "", ai)
		return got
	}
	if got := awaiting(); !strings.Contains(got, `"record":{"kind":"@matomezu/taskboard:ticket","id":"t1"}`) {
		t.Fatalf("awaiting = %s", got)
	}
	var notes []struct{ ID string }
	_ = json.Unmarshal(hub.recordAnnotations[storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}], &notes)
	if len(notes) != 1 {
		t.Fatalf("notes = %+v", notes)
	}
	read := `{"action":"@matomezu/base:note-read","args":{"note":"` + notes[0].ID + `"},"on":{"record":"t1","subject":"@matomezu/taskboard:ticket"}}`
	// 窓で利用者が直している間は、AI は変えられない（being-edited）
	editing := hub.Join("")
	lock := Locks{RecordAnnotations: map[string]map[string][]string{"@matomezu/taskboard:ticket": {"t1": {notes[0].ID}}}}
	hub.SetView(editing.id, json.RawMessage(`{}`), lock, nil, "", true, 1)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, header); !strings.Contains(got, `"reason":"being-edited"`) {
		t.Fatalf("note-read while editing = %s", got)
	}
	hub.SetView(editing.id, json.RawMessage(`{}`), Locks{}, nil, "", true, 2)
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, header); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-read = %s", got)
	}
	if got := awaiting(); strings.Contains(got, `"record":`) {
		t.Fatalf("after reading, awaiting = %s", got)
	}
	// 読まれたあとに話しかけると期限が数え始まり、過ぎると消える。窓で直している間は消さない
	talked := time.Now()
	if err := hub.Talked(talked, room); err != nil {
		t.Fatal(err)
	}
	held := func() int {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		var now []struct{ ID string }
		_ = json.Unmarshal(hub.recordAnnotations[storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}], &now)
		return len(now)
	}
	hub.SetView(editing.id, json.RawMessage(`{}`), lock, nil, "", true, 3)
	if err := hub.Expire(talked.Add(400 * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := held(); got != 1 {
		t.Fatalf("while editing, notes = %d", got)
	}
	hub.SetView(editing.id, json.RawMessage(`{}`), Locks{}, nil, "", true, 4)
	if err := hub.Expire(talked.Add(400 * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := held(); got != 0 {
		t.Fatalf("after the expiry, notes = %d", got)
	}
}

// 起こす知らせの文は、ページの物を view に、レコードの物を read_records に案内する
func TestAwaitedWhereNamesTheRecords(t *testing.T) {
	t.Parallel()
	rec := &storage.RecordKey{Subject: "s", Record: "t1"}
	for _, c := range []struct {
		refs []awaitedRef
		want string
	}{
		{[]awaitedRef{{page: "p"}}, "view → awaiting"},
		{[]awaitedRef{{record: rec}, {record: rec}}, "read_records(s t1)"},
		{[]awaitedRef{{page: "p"}, {record: rec}}, "view → awaiting; read_records(s t1)"},
		{[]awaitedRef{{page: "p"}, {book: "b1"}}, "view → awaiting; read_book or read_folder (binder) → bookAnnotations (b1)"},
	} {
		if got := fullMarked(awaitedWhere(c.refs)); got != c.want { // 文に埋めた id の印は、キューに入れるときに外す
			t.Errorf("awaitedWhere = %q, want %q", got, c.want)
		}
	}
}

// AI に見せる鳥レンジ表示対象には名前を添える: レコードは一覧の題、ページの中の物はページの名前（引けなければ添えない）。鳥レンジの無い物は変えない
func TestShownNamedAddsNames(t *testing.T) {
	t.Parallel()
	hub, _ := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	c := hub.Join("")
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:project-add", `{"name":"P","prefix":"P-"}`, nil, "p1"),
		step("@matomezu/taskboard:ticket-add", `{"project":"p1","name":"widget","lane":"unsorted"}`, nil, "t1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("ticket = %+v, %v", done, err)
	}
	ranged := func(content string) json.RawMessage {
		return json.RawMessage(`{"id":"a","anchors":[{"regions":["screen:x"],"x":0,"y":0,"w":1,"h":1,"content":` + content + `}]}`)
	}
	if got := string(hub.shownNamed(ranged(`{"kind":"@matomezu/taskboard:ticket","id":"t1"}`))); !strings.Contains(got, `"name":"`) || !strings.Contains(got, "widget") {
		t.Fatalf("record = %s", got)
	}
	for _, same := range []json.RawMessage{
		ranged(`"none"`),
		ranged(`{"kind":"item","id":"i1","page":"nowhere"}`),
		json.RawMessage(`{"id":"a","anchors":["i1"]}`),
	} {
		if got := hub.shownNamed(same); string(got) != string(same) {
			t.Fatalf("shownNamed(%s) = %s", same, got)
		}
	}
}

// 鳥レンジで囲んだブックの名前は、待つ物の行と read_records に添え、ブックをゴミ箱に入れると、伝言は残したまま名前だけ添えなくなる
func TestATrashedBookInABirdRangeIsNotNamed(t *testing.T) {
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
	const screen = "@matomezu/base:screen-record"
	note := `{"workroom":"` + room + `","anchors":[{"regions":["@matomezu/base:dialog"],"x":0,"y":0,"w":1,"h":1,"content":{"kind":"book","id":"b1"}}],"text":"見て","removeOnRead":false}`
	c := hub.Join("")
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:screen-record-add", `{"about":{"kind":"dialog","id":"d"},"title":"Dialog"}`, nil, "s1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("screen record = %+v, %v", done, err)
	}
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:note-add", note, &engine.On{Record: "s1", Subject: screen}, "n1"),
	}, Client: c.id, Seq: 2}); err != nil || !done.OK {
		t.Fatalf("note = %+v, %v", done, err)
	}
	seen := func(named bool) {
		t.Helper()
		for _, at := range []string{"/api/ai/awaiting?session=JS", "/api/ai/records?kind=" + screen + "&id=s1"} {
			_, got := send(t, "GET", s.URL+at, "", ai)
			if !strings.Contains(got, `"id":"n1"`) || strings.Contains(got, `"name":`) != named {
				t.Errorf("%s (named: %v) = %s", at, named, got)
			}
		}
	}
	seen(true)
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{{Action: "@matomezu/base:entry-trash", Args: json.RawMessage(`{"entry":"b1"}`)}}}); err != nil || !done.OK {
		t.Fatalf("entry-trash = %+v, %v", done, err)
	}
	seen(false)
}
