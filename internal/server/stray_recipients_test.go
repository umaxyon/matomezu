package server

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 常駐が立つとき、送り先のワークルームが無い伝言とマークを、どのページからも消して保存からも消す。
// 送り先のワークルームが在る物と、送り先を持たない種類（機能台帳に無い種類も）の物は残す
func TestStartingDropsAnnotationsSentToNoWorkroom(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putRoom(t, store, "r1")
	note := func(id, room string) string {
		return `{"id":"` + id + `","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"` + room + `","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","removeOnRead":false}}`
	}
	gone := `{"id":"m1","annotation":"@matomezu/base:mark","anchors":["a"],"props":{"workroom":"gone","addedAt":"2026-11-02T00:00:00.000Z"}}`
	list := `[` + note("c1", "r1") + `,` + note("c2", "gone") + `,` + gone + `,{"id":"s1","annotation":"@ex/notes:sticky","anchors":["a"],"props":{}}]`
	// レコードの伝言も同じ
	onRecord := `[` + note("c3", "r1") + `,` + note("c4", "gone") + `]`
	ticket := storage.RecordBody{Subject: "@matomezu/taskboard:ticket", Record: "t1", Body: json.RawMessage(onRecord)}
	if err := store.Apply(storage.Batch{Annotations: []storage.PageBody{{Page: "p1", Body: json.RawMessage(list)}}, RecordNotes: []storage.RecordBody{ticket}}); err != nil {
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
	if got := heldAnnotations(h, "p1"); !slices.Equal(got, []string{"c1", "s1"}) {
		t.Fatalf("held = %v", got)
	}
	kept, err := store.Annotations()
	if err != nil {
		t.Fatal(err)
	}
	if got := string(kept["p1"]); !strings.Contains(got, `"id":"c1"`) || !strings.Contains(got, `"id":"s1"`) || strings.Contains(got, `"id":"c2"`) || strings.Contains(got, `"id":"m1"`) {
		t.Fatalf("stored = %s", got)
	}
	notes, err := store.RecordAnnotations()
	if err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(notes); !strings.Contains(got, `"id":"c3"`) || strings.Contains(got, `"id":"c4"`) {
		t.Fatalf("stored on the record = %s", got)
	}
	if got := string(h.recordNotes[storage.RecordKey{Subject: ticket.Subject, Record: "t1"}]); strings.Contains(got, `"id":"c4"`) {
		t.Fatalf("held on the record = %s", got)
	}
}
