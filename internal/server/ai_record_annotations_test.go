package server

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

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
		step("@matomezu/taskboard:ticket-add", `{"project":"p1","name":"widget"}`, nil, "t1"),
	}, Client: c.id, Seq: 2}); err != nil || !done.OK {
		t.Fatalf("ticket = %+v, %v", done, err)
	}
	changed := watchEvents(hub, "changed")
	add := `{"workroom":"` + room + `","anchors":["t1"],"text":"見て"}`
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
	if got := awaiting(); !strings.Contains(got, `"entry":{"kind":"record","id":"t1","subject":"@matomezu/taskboard:ticket"}`) {
		t.Fatalf("awaiting = %s", got)
	}
	var notes []struct{ ID string }
	_ = json.Unmarshal(hub.recordNotes[storage.RecordKey{Subject: "@matomezu/taskboard:ticket", Record: "t1"}], &notes)
	if len(notes) != 1 {
		t.Fatalf("notes = %+v", notes)
	}
	read := `{"action":"@matomezu/base:note-read","args":{"note":"` + notes[0].ID + `"},"on":{"record":"t1","subject":"@matomezu/taskboard:ticket"}}`
	if _, got := send(t, "POST", s.URL+"/api/ai/perform", read, header); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-read = %s", got)
	}
	if got := awaiting(); strings.Contains(got, `"kind":"record"`) {
		t.Fatalf("after reading, awaiting = %s", got)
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
		{[]awaitedRef{{page: "p"}}, "view shows them under awaiting"},
		{[]awaitedRef{{record: rec}, {record: rec}}, "read_records with the kind and id shows those on records (s t1)"},
		{[]awaitedRef{{page: "p"}, {record: rec}}, "view shows those on pages under awaiting, and read_records with the kind and id shows those on records (s t1)"},
	} {
		if got := awaitedWhere(c.refs); got != c.want {
			t.Errorf("awaitedWhere = %q, want %q", got, c.want)
		}
	}
}
