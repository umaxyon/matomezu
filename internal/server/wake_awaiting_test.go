package server

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 利用者が窓で伝言を付けると、送り先のワークルームに入っている AI にだけ起こす知らせが行き（ほかの AI には行かない）、
// 届く前にその伝言が読まれるか消えると、知らせは役目を終えて流れない
func TestANoteFromTheWindowWakesOnlyTheAIItIsSentTo(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	room := workroomOf(hub, a)
	const told = "note(s) or mark(s) for you"
	add := func(id string) {
		t.Helper()
		if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:note-add","args":{"workroom":"`+room+`","anchors":["a"],"text":"x","removeOnRead":false},"on":{"page":"p1"},"lang":"ja","ids":["`+id+`"],"client":"c1"}`); !strings.Contains(got, `"ok":true`) {
			t.Fatalf("note-add %s = %s", id, got)
		}
	}

	add("c1")
	if got := wakesWith(hub, "200", told); len(got) != 0 {
		t.Fatalf("wakes of the AI in the other workroom = %q", got)
	}
	if got := wakesWith(hub, "100", told); len(got) != 1 || !strings.Contains(got[0], "the user left 1 note(s)") {
		t.Fatalf("wakes of the AI the note is sent to = %q", got)
	}

	// 届く前に、送り先の AI が読んだ
	add("c2")
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:note-read","args":{"note":"c2"},"on":{"page":"p1"}}`, map[string]string{aiwire.ParticipantHeader: a}); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-read = %s", got)
	}
	if got := wakesWith(hub, "100", told); len(got) != 0 {
		t.Fatalf("wakes after the note was read = %q", got)
	}

	// 届く前に、利用者が消した
	add("c3")
	if _, got := postPerform(t, s.URL, `{"action":"@matomezu/base:note-remove","args":{"note":"c3"},"on":{"page":"p1"},"lang":"ja","client":"c1"}`); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("note-remove = %s", got)
	}
	if got := wakesWith(hub, "100", told); len(got) != 0 {
		t.Fatalf("wakes after the note was removed = %q", got)
	}
	if got := wakesWith(hub, "200", told); len(got) != 0 {
		t.Fatalf("wakes of the AI in the other workroom at the end = %q", got)
	}
	// 読まれず残った伝言の知らせは流れる
	add("c4")
	if got := wakesWith(hub, "100", told); len(got) != 1 {
		t.Fatalf("wakes of a note left unread = %q", got)
	}
}
