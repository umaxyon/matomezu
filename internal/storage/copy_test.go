package storage

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"slices"
	"testing"
)

// filled は、写す表のどれにも行があるデータベース（種類の表と、まだ種類の無いレコードも）
func filled(t *testing.T, path string) Storage {
	t.Helper()
	return fill(t, open(t, path))
}

// fill は、データベース s の、写す表のどれにも行を入れる（s を返す）
func fill(t *testing.T, s Storage) Storage {
	t.Helper()
	if err := s.SetKinds([]KindSpec{{Subject: "x:ticket", Keys: []KeySpec{{Name: "lane", Type: "text"}, {Name: "n", Type: "number"}}}}); err != nil {
		t.Fatal(err)
	}
	b := Batch{
		Pages:             []RowWrite{row("p1", 0, `{"id":"p1","title":"ページ"}`)},
		Folders:           []RowWrite{row("b1", 0, `{"id":"b1","folderRole":"book","title":"ブック"}`)},
		Entries:           []EntryPut{{ID: "b1", Folder: "library-home"}},
		Settings:          &UserBody{User: "u1", Body: json.RawMessage(`{"theme":"dark"}`)},
		Annotations:       []PageBody{{Page: "p1", Body: json.RawMessage(`[{"id":"a1"}]`)}},
		RecordAnnotations: []RecordBody{{Subject: "x:ticket", Record: "t1", Body: json.RawMessage(`[{"id":"a2"}]`)}},
		BookAnnotations:   []PageBody{{Page: "b1", Body: json.RawMessage(`[{"id":"a3"}]`)}},
		AIEditTickets:     json.RawMessage(`[{"id":"e1"}]`),
		Records: []RecordWrite{
			{Subject: "x:ticket", ID: "t1", Body: json.RawMessage(`{"id":"t1"}`), Keys: map[string]any{"lane": "l1", "n": 3}},
			{Subject: "x:loose", ID: "r1", Body: json.RawMessage(`{"id":"r1"}`)},
		},
		Counters:  []Counter{{Subject: "x:ticket", Scope: "p", Next: 4}},
		Performed: &PerformedBulk{User: "u1", Key: "k1", Results: json.RawMessage(`[1]`), Keep: 9},
	}
	if err := s.Apply(b); err != nil {
		t.Fatal(err)
	}
	// 版が 1 でない物も写るか
	if err := s.Apply(Batch{Pages: []RowWrite{row("p1", 1, `{"id":"p1","title":"ページ2"}`)}}); err != nil {
		t.Fatal(err)
	}
	// 消したページの版（gone_versions）も写るか
	if err := s.Apply(Batch{Pages: []RowWrite{row("p9", 0, `{"id":"p9"}`)}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(Batch{Pages: []RowWrite{{ID: "p9", Base: 1, Removed: true}}}); err != nil {
		t.Fatal(err)
	}
	for _, err := range []error{
		s.PutParticipantNotes("u1", json.RawMessage(`{"n":1}`)),
		s.PutDepartures("u1", json.RawMessage(`[1]`)),
		s.PutResidentRecord("u1", "r", json.RawMessage(`{"r":1}`)),
		s.PutAsset(Asset{ID: "as1", Mime: "image/png", Width: 1, Height: 2, Bytes: []byte{0, 1, 2, 255}, CreatedAt: "2026-12-12T00:00:00.000Z"}),
		s.PutCarryFile(CarryFile{ID: "cf1", Assets: []string{"as1"}, Bytes: []byte{0, 1, 2, 255}, CreatedAt: "2026-12-12T00:00:00.000Z"}),
	} {
		if err != nil {
			t.Fatal(err)
		}
	}
	return s
}

// tableRows は、写す表と種類の表の、行の全部（表 → 並べた行の文字）
func tableRows(t *testing.T, s Storage) map[string][]string {
	t.Helper()
	db := s.(*sqlStorage).db
	names, err := copiedTables(db)
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range s.(*sqlStorage).kinds {
		names = append(names, k.table)
	}
	names = append(names, "kinds")
	out := map[string][]string{}
	for _, n := range names {
		rows, err := db.Query(`SELECT * FROM ` + quoteIdent(n))
		if err != nil {
			t.Fatal(err)
		}
		cols, _ := rows.Columns()
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		for rows.Next() {
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatal(err)
			}
			out[n] = append(out[n], fmt.Sprintf("%v %q", cols, fmt.Sprint(vals...)))
		}
		rows.Close()
		slices.Sort(out[n])
	}
	return out
}

// 写した先は、写す表も種類の表も、元と同じ行を持つ（版・時刻もそのまま）。写す表の全部に行があることも確かめる
func TestCopyKeepsEveryRow(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	src := filled(t, filepath.Join(dir, "src.db"))
	dst := open(t, filepath.Join(dir, "dst.db"))
	if err := Copy(dst, src); err != nil {
		t.Fatal(err)
	}
	want, got := tableRows(t, src), tableRows(t, dst)
	tables, _ := copiedTables(src.(*sqlStorage).db)
	for _, n := range tables {
		if len(want[n]) == 0 {
			t.Errorf("the filled storage has no rows in %s: fill it so that the copy of it is checked", n)
		}
	}
	for n, rows := range want {
		if !slices.Equal(rows, got[n]) {
			t.Errorf("%s:\n got %v\nwant %v", n, got[n], rows)
		}
	}
	r, err := dst.Record("x:ticket", "t1")
	if err != nil || r == nil || r.Version != 1 {
		t.Fatalf("record in the copy: %+v, %v", r, err)
	}
	found, err := dst.Find("x:ticket", Query{Where: []Cond{{Key: "lane", Op: "eq", Value: "l1"}}})
	if err != nil || len(found) != 1 {
		t.Fatalf("find by an index key in the copy: %+v, %v", found, err)
	}
}

// 写す先にあったデータは残らない（種類の表も、探す文字も）
func TestCopyReplacesWhatWasThere(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	src := open(t, filepath.Join(dir, "src.db"))
	dst := filled(t, filepath.Join(dir, "dst.db"))
	if err := dst.SyncSearch([]string{"x:ticket"}, []SearchText{{Kind: "x:ticket", Ref: "t1", Title: "古いチケット"}}); err != nil {
		t.Fatal(err)
	}
	if err := Copy(dst, src); err != nil {
		t.Fatal(err)
	}
	want, got := tableRows(t, src), tableRows(t, dst)
	for n, rows := range got {
		if !slices.Equal(rows, want[n]) {
			t.Errorf("%s:\n got %v\nwant %v", n, rows, want[n])
		}
	}
	if len(dst.(*sqlStorage).kinds) != 0 {
		t.Fatalf("kinds left: %+v", dst.(*sqlStorage).kinds)
	}
	res, err := dst.Search(SearchQuery{Terms: []string{"チケット"}, Limit: 10})
	if err != nil || len(res.Hits) != 0 {
		t.Fatalf("search texts left: %+v, %v", res, err)
	}
}

// copyTable は行をまとめて写す: 行の数の境目をまたいでも、端数が残っても、上限より大きな値 1 つでも、行は全部写る
func TestCopyInBatches(t *testing.T) {
	rows, bytes := copyBatchRows, copyBatchBytes
	copyBatchRows, copyBatchBytes = 3, 100
	t.Cleanup(func() { copyBatchRows, copyBatchBytes = rows, bytes })
	dir := t.TempDir()
	src := fill(t, sqliteAt(t, filepath.Join(dir, "src.db")))
	var b Batch
	for i := range 7 {
		b.Pages = append(b.Pages, row(fmt.Sprintf("q%d", i), 0, fmt.Sprintf(`{"id":"q%d"}`, i)))
	}
	if err := src.Apply(b); err != nil {
		t.Fatal(err)
	}
	if err := src.PutAsset(Asset{ID: "big", Mime: "image/png", Width: 1, Height: 1, Bytes: make([]byte, 1000), CreatedAt: "2026-12-12T00:00:00.000Z"}); err != nil {
		t.Fatal(err)
	}
	dst := open(t, filepath.Join(dir, "dst.db"))
	if err := Copy(dst, src); err != nil {
		t.Fatal(err)
	}
	want, got := tableRows(t, src), tableRows(t, dst)
	for n, rows := range want {
		if !slices.Equal(rows, got[n]) {
			t.Errorf("%s:\n got %v\nwant %v", n, got[n], rows)
		}
	}
}
