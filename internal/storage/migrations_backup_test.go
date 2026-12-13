package storage

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func backups(t *testing.T, dir string) []string {
	t.Helper()
	es, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	out := []string{}
	for _, e := range es {
		out = append(out, e.Name())
	}
	return out
}

// 表の形を移し替えるときは、移し替える前のデータベースを、形の番号を名前に入れてバックアップのフォルダへ写す。移し替える物が無ければ写さない
func TestTheDataIsBackedUpBeforeItsFormChanges(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	path, dst := filepath.Join(dir, "data.db"), filepath.Join(dir, "backups")
	beforeMigration(t, path, 29)
	s, err := OpenSQLiteWith(path, OpenOptions{BackupsDir: dst})
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	got := backups(t, dst)
	if len(got) != 1 || !strings.HasPrefix(got[0], "before-form-") || !strings.HasSuffix(got[0], "-v29.db") {
		t.Fatalf("backups: %v", got)
	}
	s, err = OpenSQLiteWith(path, OpenOptions{BackupsDir: dst})
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	if got := backups(t, dst); len(got) != 1 {
		t.Fatalf("backed up again without a change of form: %v", got)
	}
}

// 開いたあとに整えても（索引をまとめ直し、空いた所を詰める）、探す文字の当たりは変わらない
func TestTidyingKeepsTheSearchHits(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	s := open(t, path)
	putTexts(t, s, SearchText{Kind: "x:card", Ref: "a", Title: "apple pie"}, SearchText{Kind: "x:card", Ref: "b", Body: "banana bread"})
	putTexts(t, s, SearchText{Kind: "x:card", Ref: "c", Body: "apple banana"}, SearchText{Kind: "x:card", Ref: "a", Removed: true})
	want := refs(search(t, s, "apple", "banana"))
	s.Close()
	s, err := OpenSQLiteWith(path, OpenOptions{Tidy: true})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if got := refs(search(t, s, "apple", "banana")); !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}
