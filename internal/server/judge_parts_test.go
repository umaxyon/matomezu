package server

import (
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 一度に渡す大きさを超えて分けて確かめるブックどうしでも、先のブックとページの id が重なるブックは見つかり、読めない物のフォルダへ移る
func TestBooksJudgedInPartsStillFindASharedPage(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	store, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	page := func(id, text string) string {
		return `{"kind":"page","id":"` + id + `","type":"@matomezu/markdown:markdown","title":"` + id + `","paper":"@matomezu/base:a4","orientation":"portrait","text":"` + text + `"}`
	}
	// 2 冊で 1 回に渡す大きさ（engine の partBytes）を超える
	long := strings.Repeat(strings.Repeat("x", 99)+" ", 15000)
	if parts := engine.PartsBySize(2, func(int) int { return len(long) }); len(parts) != 2 {
		t.Fatalf("the two books are not judged in parts: %v", parts)
	}
	putBook(t, store, `{"id":"b1","title":"B1","lineup":[`+page("p1", "shared")+`,`+page("p2", long)+`]}`)
	putBook(t, store, `{"id":"b2","title":"B2","lineup":[`+page("p3", long)+`]}`)
	v := versionsOf(t, store)
	if err := store.Apply(storage.Batch{
		Folders: []storage.RowWrite{
			{ID: "b3", Body: json.RawMessage(`{"folderRole":"book","id":"b3","title":"B3","lineup":[{"kind":"page","id":"p1"}]}`)},
			{ID: storage.HomeID, Base: v[storage.HomeID], Body: storage.HomeBody([]json.RawMessage{storage.RefOf("book", "b1"), storage.RefOf("book", "b2"), storage.RefOf("book", "b3")})},
		},
		Entries: []storage.EntryPut{{ID: "b3", Folder: storage.HomeID}},
	}); err != nil {
		t.Fatal(err)
	}
	store.Close()
	_, h := serveStore(t, path)
	if got := unreadableRefs(t, h); !slices.Equal(got, [][2]string{{"b3", "W006"}}) {
		t.Fatalf("the unreadable folder = %v", got)
	}
}
