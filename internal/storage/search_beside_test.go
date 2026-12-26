package storage

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

// 索引が別のデータベースにあるとき（PostgreSQL）、索引を書けなくても、書けている本体は失敗にしない
func TestApplySucceedsWhenOnlyTheSearchIndexBesideFails(t *testing.T) {
	s := open(t, filepath.Join(t.TempDir(), "d.db"))
	beside, err := OpenSQLite(filepath.Join(t.TempDir(), "search.db"))
	if err != nil {
		t.Fatal(err)
	}
	beside.Close()
	was := s.(*sqlStorage).search
	s.(*sqlStorage).search = beside.(*sqlStorage).search
	defer func() { s.(*sqlStorage).search = was }()
	parts := []float64{}
	if err := s.Apply(Batch{
		Pages:       []RowWrite{{ID: "p", Body: json.RawMessage(`{"id":"p"}`)}},
		SearchTexts: []SearchText{{Kind: "page", Ref: "p", Title: "t"}},
		Progress:    func(part float64) { parts = append(parts, part) },
	}); err != nil {
		t.Fatalf("apply = %v", err)
	}
	pages, err := s.Pages()
	if err != nil || len(pages) != 1 {
		t.Fatalf("pages = %v, %v", pages, err)
	}
	if len(parts) == 0 {
		t.Fatal("no progress was told")
	}
}
