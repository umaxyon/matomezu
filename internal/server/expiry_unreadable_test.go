package server

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// 期限の過ぎた伝言は、読めない物のフォルダの中のページとバインダからも消える（読めるページと同じ）。期限の数え始まっていない伝言は、どちらにも残る
func TestExpiryReachesTheUnreadableFolder(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	putBook(t, store, `{"id":"b2","title":"U","lineup":[{"kind":"page","id":"u1","type":"@foo/stamps:board","title":"Stamps","paper":"@matomezu/base:a4","orientation":"landscape","stamps":[1]}]}`)
	putRoom(t, store, "r1")
	note := func(id, talked string) string {
		return `{"id":"` + id + `","annotation":"@matomezu/base:note","anchors":["a"],"props":{"workroom":"r1","text":"x","bubble":true,"addedAt":"2026-11-02T00:00:00.000Z","readAt":"2026-11-02T00:01:00.000Z",` + talked + `"removeOnRead":false}}`
	}
	const talked = `"talkedAt":"2026-11-02T00:02:00.000Z",`
	list := func(expired, kept string) json.RawMessage {
		return json.RawMessage(`[` + note(expired, talked) + `,` + note(kept, "") + `]`)
	}
	// d9 は、タイプが機能台帳に無いブックの外のバインダ（バインダごと移る）
	if err := store.Apply(storage.Batch{
		Pages: []storage.RowWrite{{ID: "u2", Body: json.RawMessage(`{"kind":"page","id":"u2","type":"@foo/stamps:board","title":"In","paper":"@matomezu/base:a4","orientation":"landscape","stamps":[1]}`)}},
		Folders: []storage.RowWrite{
			{ID: "d9", Body: json.RawMessage(`{"folderRole":"binder","id":"d9","title":"D","pageType":"@foo/stamps:board","lineup":[{"kind":"page","id":"u2"}]}`)},
			{ID: storage.HomeID, Base: versionsOf(t, store)[storage.HomeID], Body: storage.HomeBody([]json.RawMessage{storage.RefOf("book", "b1"), storage.RefOf("book", "b2"), storage.RefOf("binder", "d9")})},
		},
		Entries:         []storage.EntryPut{{ID: "d9", Folder: storage.HomeID}, {ID: "u2", Folder: "d9"}},
		Annotations:     []storage.PageBody{{Page: "p1", Body: list("c1", "c2")}, {Page: "u1", Body: list("c3", "c4")}},
		BookAnnotations: []storage.PageBody{{Page: "d9", Body: list("c5", "c6")}},
	}); err != nil {
		t.Fatal(err)
	}
	_, hub := joinWorld(t, store)
	hub.mu.Lock()
	unreadable := hub.inUnreadable("u1") && hub.inUnreadable("d9")
	hub.mu.Unlock()
	if !unreadable {
		t.Fatal("u1 and d9 are not in the unreadable folder")
	}
	if err := hub.Expire(time.Date(2026, 11, 3, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatal(err)
	}
	hub.mu.Lock()
	binder := string(hub.bookAnnotations["d9"])
	hub.mu.Unlock()
	if strings.Contains(binder, `"c5"`) || !strings.Contains(binder, `"c6"`) {
		t.Fatalf("after the expiry: d9 %s", binder)
	}
	if p, u := heldAnnotations(hub, "p1"), heldAnnotations(hub, "u1"); !slices.Equal(p, []string{"c2"}) || !slices.Equal(u, []string{"c4"}) {
		t.Fatalf("after the expiry: p1 %v, u1 %v", p, u)
	}
}
