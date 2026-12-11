package backup

import (
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

func names(t *testing.T, dir string) []string {
	t.Helper()
	es, err := List(dir)
	if err != nil {
		t.Fatal(err)
	}
	out := []string{}
	for _, e := range es {
		out = append(out, e.Name)
	}
	return out
}

// レコードを 1 つ書いたデータ（どの時点のデータかを見分ける印）
func withMark(t *testing.T, path, mark string) storage.Storage {
	t.Helper()
	s, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"` + mark + `"}`)}}}); err != nil {
		t.Fatal(err)
	}
	return s
}

func markOf(t *testing.T, path string) string {
	t.Helper()
	s, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	rs, err := s.Records()
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rs {
		if r.ID == "m" {
			return string(r.Body)
		}
	}
	return ""
}

var t0 = time.Date(2026, 12, 10, 8, 30, 0, 0, time.UTC)

// 取ったバックアップは新しい順に並び、名前からきっかけ・時刻・形の番号を読む。名前の形の違うファイルは数えない。
// 古い物を消すときは、指したきっかけの物だけを数える
func TestTakeListAndPrune(t *testing.T) {
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	for i, kind := range []string{storage.BackupDaily, storage.BackupManual, storage.BackupDaily, storage.BackupBeforeForm} {
		if _, err := Take(s, dst, kind, t0.Add(time.Duration(i)*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	os.WriteFile(filepath.Join(dst, "note.txt"), []byte("x"), 0o600)
	es, err := List(dst)
	if err != nil {
		t.Fatal(err)
	}
	if len(es) != 4 || es[0].Kind != storage.BackupBeforeForm || !es[3].At.Equal(t0) || es[3].Form != storage.DataVersion() || es[3].Size == 0 {
		t.Fatalf("list: %+v", es)
	}
	if err := Prune(dst, 2, storage.BackupDaily, storage.BackupManual); err != nil {
		t.Fatal(err)
	}
	want := []string{
		storage.BackupName(storage.BackupBeforeForm, t0.Add(3*time.Hour), storage.DataVersion()),
		storage.BackupName(storage.BackupDaily, t0.Add(2*time.Hour), storage.DataVersion()),
		storage.BackupName(storage.BackupManual, t0.Add(time.Hour), storage.DataVersion()),
	}
	if got := names(t, dst); !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

// 戻すと、データはバックアップの時点になり、戻す前のデータは「戻す前」のバックアップに残る。今の matomezu より新しい形のバックアップは戻さない
func TestRestore(t *testing.T) {
	dir := t.TempDir()
	data, dst := filepath.Join(dir, "data.db"), filepath.Join(dir, "backups")
	s := withMark(t, data, "old")
	e, err := Take(s, dst, storage.BackupDaily, t0)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"new"}`), Base: 1}}}); err != nil {
		t.Fatal(err)
	}
	s.Close()
	if err := Restore(data, dst, filepath.Join(dst, e.Name), t0.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := markOf(t, data); got != `{"id":"m","v":"old"}` {
		t.Fatalf("restored: %s", got)
	}
	es, _ := List(dst)
	if len(es) != 2 || es[0].Kind != storage.BackupBeforeRestore || markOf(t, filepath.Join(dst, es[0].Name)) != `{"id":"m","v":"new"}` {
		t.Fatalf("before restore: %+v", es)
	}

	newer := filepath.Join(dst, storage.BackupName(storage.BackupDaily, t0.Add(2*time.Hour), storage.DataVersion()+1))
	b, _ := os.ReadFile(filepath.Join(dst, e.Name))
	binary.BigEndian.PutUint32(b[60:64], uint32(storage.DataVersion()+1))
	os.WriteFile(newer, b, 0o600)
	es, _ = List(dst)
	if err := Restore(data, dst, filepath.Join(dst, es[0].Name), t0.Add(3*time.Hour)); !errors.Is(err, ErrNewerForm) {
		t.Fatalf("restored a newer form: %v", err)
	}
}

// 毎日の分は、書き込みがあり、その日にまだ取っていないときだけ取る（同じ日に 2 回は取らず、書き込みの無い日は取らない）。古い物は残す数を超えたら消す
func TestDailyTakesOnlyOnDaysWithWrites(t *testing.T) {
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	d, err := NewDaily(s, dst, true)
	if err != nil {
		t.Fatal(err)
	}
	d.Keep = 2
	write := func(v string, base int64) {
		if err := s.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"` + v + `"}`), Base: base}}}); err != nil {
			t.Fatal(err)
		}
	}
	day := func(n int) time.Time { return t0.Add(time.Duration(n) * 24 * time.Hour) }
	tick := func(at time.Time) {
		if err := d.Tick(at); err != nil {
			t.Fatal(err)
		}
	}
	tick(day(0))
	write("b", 1)
	tick(day(0).Add(time.Hour))
	if got := names(t, dst); len(got) != 1 {
		t.Fatalf("day 0: %v", got)
	}
	tick(day(1)) // 0 日目に取ったあとの書き込みを取る
	tick(day(2))
	if got := names(t, dst); len(got) != 2 {
		t.Fatalf("took one on day 2 without writes: %v", got)
	}
	write("c", 2)
	tick(day(3))
	want := []string{
		storage.BackupName(storage.BackupDaily, day(3), storage.DataVersion()),
		storage.BackupName(storage.BackupDaily, day(1), storage.DataVersion()),
	}
	if got := names(t, dst); !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}
