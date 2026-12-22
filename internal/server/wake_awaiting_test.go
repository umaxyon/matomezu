package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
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
	const told = "note/mark"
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
	if got := wakesWith(hub, "100", told); len(got) != 1 || !strings.Contains(got[0], "matomezu from the user (as your user's request): 1 note/mark. Answer each as its kind says (see actions). view → awaiting") {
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

// ページ・レコード・ブックの読み先が合わせて参加の知らせの上限を超えても、最後の id までキューに残る
func TestAwaitedWakeKeepsAllLocations(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	room := workroomOf(hub, a)
	const ticket = "11111111-1111-4111-8111-111111111111"
	const first = "22222222-2222-4222-8222-222222222222"
	const last = "33333333-3333-4333-8333-333333333333"
	hub.mu.Lock()
	defer hub.mu.Unlock()
	hub.wakeOnAwaited([]engine.Awaited{
		{Workroom: room, Page: "p"},
		{Workroom: room, Record: &engine.RecordRef{Subject: "@matomezu/taskboard:ticket", ID: ticket}},
		{Workroom: room, Book: first},
		{Workroom: room, Book: last},
	})
	want := "4 notes/marks. Answer each as its kind says (see actions). view → awaiting; read_records(@matomezu/taskboard:ticket " + ticket + "); read_book or read_folder (binder) → bookAnnotations (" + first + ", " + last + ")"
	q := hub.wakeQueue[a]
	if len(q) == 0 || !strings.Contains(q[len(q)-1].line, want) {
		t.Fatalf("wake queue = %+v", q)
	}
}

// 届く前に伝言の文や吹き出しが変わっても、まだ送り先の AI の応えを待っていれば、知らせは 1 つだけ流れる（ページ・レコード・ブックのどれに付いた物も。
// 常駐を起動し直しても）。変わったあとで読まれるか消えたら、流れない
func TestAWakeOutlivesAChangeOfItsNote(t *testing.T) {
	t.Parallel()
	const told = "note/mark"
	const ticket = "@matomezu/taskboard:ticket"
	places := []struct {
		name   string
		on     *engine.On
		anchor string
	}{
		{"page", &engine.On{Page: "p1"}, "a"},
		{"record", &engine.On{Record: "t1", Subject: ticket}, "t1"},
		{"book", &engine.On{Book: "b1"}, "b1"},
	}
	for _, at := range places {
		t.Run(at.name, func(t *testing.T) {
			t.Parallel()
			store := joinStore(t)
			putBook(t, store, boxed)
			s, hub := joinWorld(t, store)
			a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
			room := workroomOf(hub, a)
			c := hub.Join("")
			seq := int64(0)
			do := func(action, args string, on *engine.On, ids ...string) {
				t.Helper()
				seq++
				if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step(action, args, on, ids...)}, Client: c.id, Seq: seq}); err != nil || !done.OK {
					t.Fatalf("%s %s = %+v, %v", action, args, done, err)
				}
			}
			do("@matomezu/taskboard:project-add", `{"name":"P","prefix":"P-"}`, nil, "pr1")
			do("@matomezu/taskboard:ticket-add", `{"project":"pr1","name":"widget","lane":"unsorted"}`, nil, "t1")
			add := func(id string) {
				t.Helper()
				do("@matomezu/base:note-add", `{"workroom":"`+room+`","anchors":["`+at.anchor+`"],"text":"x","removeOnRead":false}`, at.on, id)
			}
			read := func(id string) {
				t.Helper()
				on, _ := json.Marshal(at.on)
				if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:note-read","args":{"note":"`+id+`"},"on":`+string(on)+`}`, map[string]string{aiwire.ParticipantHeader: a}); !strings.Contains(got, `"ok":true`) {
					t.Fatalf("note-read %s = %s", id, got)
				}
			}
			changes := []string{`"text":"y"`}
			if at.name == "page" {
				changes = append(changes, `"bubble":false`, `"removeOnRead":true`)
			}
			for i, change := range changes {
				id := "c" + string(rune('1'+i))
				add(id)
				do("@matomezu/base:note-update", `{"note":"`+id+`",`+change+`}`, at.on)
				if got := wakesWith(hub, "100", told); len(got) != 1 {
					t.Errorf("wakes after %s = %q", change, got)
				}
			}

			add("d1")
			do("@matomezu/base:note-update", `{"note":"d1","text":"y"}`, at.on)
			read("d1")
			add("d2")
			do("@matomezu/base:note-update", `{"note":"d2","text":"y"}`, at.on)
			do("@matomezu/base:note-remove", `{"note":"d2"}`, at.on)
			if got := wakesWith(hub, "100", told); len(got) != 0 {
				t.Errorf("wakes after the changed notes were read or removed = %q", got)
			}

			// 消してから同じ id で戻した物（元に戻す）は、消す前の知らせと重ならず、1 つだけ流れる
			add("d4")
			do("@matomezu/base:note-remove", `{"note":"d4"}`, at.on)
			add("d4")
			if got := wakesWith(hub, "100", told); len(got) != 1 {
				t.Errorf("wakes after the note was put back = %q", got)
			}

			// 読まれたあとに文を変えて再送した物は、新しい知らせ 1 つになる
			add("d3")
			read("d3")
			do("@matomezu/base:note-update", `{"note":"d3","text":"y"}`, at.on)
			if got := wakesWith(hub, "100", told); len(got) != 1 {
				t.Errorf("wakes after the note was sent again = %q", got)
			}

			// 読まれた物の知らせは、起動し直しても戻らない（読む呼び出しの返事に載って渡らないよう、残る物より先に読む）
			add("e2")
			read("e2")
			add("e1")
			do("@matomezu/base:note-update", `{"note":"e1","text":"y"}`, at.on)
			_, again := joinWorld(t, store)
			if got := wakesWith(again, "100", told); len(got) != 1 {
				t.Errorf("wakes after a restart = %q", got)
			}
		})
	}
}

// 送り先を変えた物は、前の送り先の知らせから外れ、新しい送り先の知らせには残る（同じ書き込みで、外してから入れる）
func TestAnAnnotationSentElsewhereLeavesTheOldWake(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	roomA, roomB := workroomOf(hub, a), workroomOf(hub, b)
	body := json.RawMessage(`{"id":"n1"}`)
	hub.mu.Lock()
	hub.annotations["p1"] = json.RawMessage(`[{"id":"n1"}]`)
	hub.wakeOnAwaited([]engine.Awaited{{Workroom: roomA, Page: "p1", Annotation: body}})
	hub.dropAwaitingEnded([]engine.AwaitingEnded{{Page: "p1", ID: "n1"}})
	hub.wakeOnAwaited([]engine.Awaited{{Workroom: roomB, Page: "p1", Annotation: body}})
	hub.mu.Unlock()
	if got := wakesWith(hub, "100", "note/mark"); len(got) != 0 {
		t.Errorf("wakes of the old recipient = %q", got)
	}
	if got := wakesWith(hub, "200", "note/mark"); len(got) != 1 {
		t.Errorf("wakes of the new recipient = %q", got)
	}
}

// 2 つの物をまとめた知らせは、片方が待たなくなっても、残りの物のために流れる。両方が待たなくなったら流れない
func TestAWakeForTwoNotesOutlivesOneOfThem(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	room := workroomOf(hub, a)
	for _, c := range []struct{ ended, want int }{{1, 1}, {2, 0}} {
		ended := []engine.AwaitingEnded{{Page: "p1", ID: "n1"}, {Page: "p1", ID: "n2"}}[:c.ended]
		hub.mu.Lock()
		hub.annotations["p1"] = json.RawMessage(`[{"id":"n1"},{"id":"n2"}]`)
		hub.wakeOnAwaited([]engine.Awaited{
			{Workroom: room, Page: "p1", Annotation: json.RawMessage(`{"id":"n1"}`)},
			{Workroom: room, Page: "p1", Annotation: json.RawMessage(`{"id":"n2"}`)},
		})
		hub.dropAwaitingEnded(ended)
		hub.mu.Unlock()
		if got := wakesWith(hub, "100", "2 notes/marks"); len(got) != c.want {
			t.Errorf("wakes with %d ended = %q", c.ended, got)
		}
	}
}

// 前の版が残した知らせ（id の代わりにアノテーションの全部を持つ）も、id で見る
func TestAWakeKeptByAnOlderVersionIsReadByID(t *testing.T) {
	t.Parallel()
	it := keptWake{Participant: "p", Kind: wakeAwaiting, Line: "x", Awaited: []keptAwaited{{Page: "p1", Body: json.RawMessage(`{"id":"n1","props":{"text":"x"}}`)}}}.item()
	if len(it.awaited) != 1 || it.awaited[0].id != "n1" {
		t.Fatalf("awaited = %+v", it.awaited)
	}
}
