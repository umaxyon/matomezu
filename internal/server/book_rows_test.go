package server

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// bookRowsHub は、バインダ・バインダ背景・参照エントリ・行の無いページを持つブック b と、そのほかの物の表だけを持つハブ
func bookRowsHub() *Hub {
	page := func(id string) row {
		return newPageRow(json.RawMessage(`{"kind":"page","id":"`+id+`","type":"t","title":"<`+id+`>"}`), 1)
	}
	return &Hub{
		pages: map[string]row{"p1": page("p1"), "s1": page("s1"), "s2": page("s2"), "bg": page("bg"), "other": page("other")},
		folders: map[string]folderRow{
			"b": newFolderRow(json.RawMessage(`{"folderRole":"book","id":"b","title":"B","lineup":[{"kind":"page","id":"p1"},{"kind":"page","id":"gone"},`+
				`{"kind":"reference","id":"r","of":{"kind":"page","id":"other"}},{"kind":"binder","id":"bd"}]}`), 1),
			"bd":           newFolderRow(json.RawMessage(`{"folderRole":"binder","id":"bd","title":"BD","pageType":"t","lineup":[{"kind":"page","id":"s1"},{"kind":"page","id":"s2"}],"background":{"kind":"page","id":"bg"}}`), 1),
			storage.HomeID: newFolderRow(json.RawMessage(`{"folderRole":"home","id":"`+storage.HomeID+`","lineup":[{"kind":"book","id":"b"}]}`), 1),
		},
	}
}

// 表から引いたブックのページの id は、組んだ本文のページの id と同じ
func TestPagesInABookAreThePagesOfItsBody(t *testing.T) {
	t.Parallel()
	h := bookRowsHub()
	got, want := h.pagesIn("b"), pageIDs(h.assemble("b"))
	if !slices.Equal(got, want) || !slices.Equal(got, []string{"p1", "gone", "s1", "s2"}) {
		t.Fatalf("pagesIn = %v, pages of the body = %v", got, want)
	}
}

// 写し取った行だけで、表の全部から組んだときと同じ本文を組める
func TestABookIsAssembledFromItsOwnRows(t *testing.T) {
	t.Parallel()
	h := bookRowsHub()
	rows := bookRows{map[string]row{}, map[string]folderRow{}}
	rows.add(h, "b")
	if ids := slices.Sorted(maps.Keys(rows.pages)); !slices.Equal(ids, []string{"bg", "p1", "s1", "s2"}) || len(rows.folders) != 2 {
		t.Fatalf("rows = %v and %d folders", ids, len(rows.folders))
	}
	if got, want := string(rows.assemble("b", false)), string(h.assemble("b")); got != want || !strings.Contains(got, `"background":{"kind":"page","id":"bg"`) {
		t.Fatalf("assembled = %s\nwant %s", got, want)
	}
}

// 大きな組は分けて渡し、どのステージエントリも 1 度ずつ、id と同じ順に渡す
func TestAnnotatedEntriesAreGivenInParts(t *testing.T) {
	t.Parallel()
	var entries []annotatedEntry
	for i := range 3 {
		id := fmt.Sprintf("p%d", i)
		body := json.RawMessage(`{"id":"` + id + `","title":"` + strings.Repeat("x", 3<<19) + `"}`)
		entries = append(entries, annotatedEntry{id: id, kind: storage.KindPage, pages: []json.RawMessage{body}})
	}
	var got []string
	calls := 0
	err := pairsInParts(entries, func(pairs []engine.Annotated, ids []string) error {
		calls++
		for i, p := range pairs {
			if !strings.HasPrefix(string(p.Page), `{"id":"`+ids[i]+`"`) {
				t.Errorf("the pair of %s is another page", ids[i])
			}
		}
		got = append(got, ids...)
		return nil
	})
	if err != nil || calls != 3 || !slices.Equal(got, []string{"p0", "p1", "p2"}) {
		t.Fatalf("%d calls, %v, %v", calls, got, err)
	}
}
