package storage

import (
	"database/sql"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func names(t *testing.T, dir string) []string {
	t.Helper()
	es, err := ListBackups(dir)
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
func withMark(t *testing.T, path, mark string) Storage {
	t.Helper()
	s, err := OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(Batch{Records: []RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"` + mark + `"}`)}}}); err != nil {
		t.Fatal(err)
	}
	return s
}

func markOf(t *testing.T, path string) string {
	t.Helper()
	s, err := OpenSQLite(path)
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
	sqliteOnly(t)
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	for i, kind := range []string{BackupDaily, BackupManual, BackupDaily, BackupBeforeForm} {
		if _, err := TakeBackup(s, dst, kind, t0.Add(time.Duration(i)*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	os.WriteFile(filepath.Join(dst, "note.txt"), []byte("x"), 0o600)
	es, err := ListBackups(dst)
	if err != nil {
		t.Fatal(err)
	}
	if len(es) != 4 || es[0].Kind != BackupBeforeForm || !es[3].At.Equal(t0) || es[3].Form != DataVersion() || es[3].Size == 0 {
		t.Fatalf("list: %+v", es)
	}
	if err := PruneBackups(dst, 2, BackupDaily, BackupManual); err != nil {
		t.Fatal(err)
	}
	want := []string{
		BackupName(BackupBeforeForm, t0.Add(3*time.Hour), DataVersion()),
		BackupName(BackupDaily, t0.Add(2*time.Hour), DataVersion()),
		BackupName(BackupManual, t0.Add(time.Hour), DataVersion()),
	}
	if got := names(t, dst); !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

// 戻すと、データはバックアップの時点になり、戻す前のデータは「戻す前」のバックアップに残る。今の matomezu より新しい形のバックアップは戻さない
func TestRestore(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	data, dst := filepath.Join(dir, "data.db"), filepath.Join(dir, "backups")
	s := withMark(t, data, "old")
	e, err := TakeBackup(s, dst, BackupDaily, t0)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(Batch{Records: []RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"new"}`), Base: 1}}}); err != nil {
		t.Fatal(err)
	}
	s.Close()
	used, err := usedVersionsOf(data)
	top := used.top
	if err != nil || top < 2 {
		t.Fatalf("max version before restore = %d, %v", top, err)
	}
	if _, err := RestoreData(data, dst, filepath.Join(dst, e.Name), t0.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	// 戻した物の版は、前のデータのどの版よりも大きい（前に答えた版の番号が、戻した中身に付かない）
	if after, err := usedVersionsOf(data); err != nil || after.top <= top {
		t.Fatalf("max version after restore = %d, %v (before %d)", after.top, err, top)
	}
	if v := versionOfMark(t, data); v <= top {
		t.Fatalf("restored mark has version %d, not past %d", v, top)
	}
	if got := markOf(t, data); got != `{"id":"m","v":"old"}` {
		t.Fatalf("restored: %s", got)
	}
	es, _ := ListBackups(dst)
	if len(es) != 2 || es[0].Kind != BackupBeforeRestore || markOf(t, filepath.Join(dst, es[0].Name)) != `{"id":"m","v":"new"}` {
		t.Fatalf("before restore: %+v", es)
	}

	newer := filepath.Join(dst, BackupName(BackupDaily, t0.Add(2*time.Hour), DataVersion()+1))
	b, _ := os.ReadFile(filepath.Join(dst, e.Name))
	binary.BigEndian.PutUint32(b[60:64], uint32(DataVersion()+1))
	os.WriteFile(newer, b, 0o600)
	es, _ = ListBackups(dst)
	if _, err := RestoreData(data, dst, filepath.Join(dst, es[0].Name), t0.Add(3*time.Hour)); !errors.Is(err, ErrNewerForm) {
		t.Fatalf("restored a newer form: %v", err)
	}
}

// 毎日の分は、書き込みがあり、その日にまだ取っていないときだけ取る（同じ日に 2 回は取らず、書き込みの無い日は取らない）。古い物は残す数を超えたら消す
func TestDailyTakesOnlyOnDaysWithWrites(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	policy := BackupPolicy{Dir: dst, Keep: 2}
	d, err := NewDailyBackups(s, func() BackupPolicy { return policy }, true)
	if err != nil {
		t.Fatal(err)
	}
	write := func(v string, base int64) {
		if err := s.Apply(Batch{Records: []RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"` + v + `"}`), Base: base}}}); err != nil {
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
		BackupName(BackupDaily, day(3), DataVersion()),
		BackupName(BackupDaily, day(1), DataVersion()),
	}
	if got := names(t, dst); !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}

	// 今すぐの分は、毎日の分と合わせて残す数に整理する
	if _, err := d.TakeNow(day(4)); err != nil {
		t.Fatal(err)
	}
	want = []string{BackupName(BackupManual, day(4), DataVersion()), want[0]}
	if got := names(t, dst); !slices.Equal(got, want) {
		t.Fatalf("after taking now: got %v, want %v", got, want)
	}
}

// writesWhileTaken は、バックアップを取り終えたところで write を行う（取っている間の書き込みは、取った物に入らない）
type writesWhileTaken struct {
	Storage
	write func()
}

func (s writesWhileTaken) BackupTo(path string) error {
	err := s.Storage.BackupTo(path)
	s.write()
	return err
}

// 今すぐの分を取っている間の書き込みは、取った物に入らないので、次の日の分を取る
func TestWritesWhileTakingNowAreTakenTheNextDay(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	base := int64(1)
	busy := writesWhileTaken{s, func() {
		if err := s.Apply(Batch{Records: []RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"b"}`), Base: base}}}); err != nil {
			t.Fatal(err)
		}
		base++
	}}
	d, err := NewDailyBackups(busy, func() BackupPolicy { return BackupPolicy{Dir: dst, Keep: 5} }, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.TakeNow(t0); err != nil {
		t.Fatal(err)
	}
	if err := d.Tick(t0.Add(24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := names(t, dst); len(got) != 2 {
		t.Fatalf("the write during the backup is in no backup: %v", got)
	}
}

// 取っている間に残す数を増やすと、増やした数で残す
func TestKeepRaisedWhileTakingIsUsed(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	keep, raise := 2, func() {}
	d, err := NewDailyBackups(writesWhileTaken{s, func() { raise() }}, func() BackupPolicy { return BackupPolicy{Dir: dst, Keep: keep} }, false)
	if err != nil {
		t.Fatal(err)
	}
	for i := range 3 {
		if i == 2 {
			raise = func() { keep = 5 }
		}
		if _, err := d.TakeNow(t0.Add(time.Duration(i) * time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	if got := names(t, dst); len(got) != 3 {
		t.Fatalf("a backup was removed by the number before it was raised: %v", got)
	}
}

// 閉じずに止まった保管庫のファイルを戻すと、-wal にだけ在る書き込みも戻る
func TestRestoreKeepsWritesLeftInTheWAL(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	live, src, data := filepath.Join(dir, "live.db"), filepath.Join(dir, "src.db"), filepath.Join(dir, "data.db")
	withMark(t, data, "now").Close()
	withMark(t, live, "old").Close()
	s, err := OpenSQLite(live)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if err := s.Apply(Batch{Records: []RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"last"}`), Base: 1}}}); err != nil {
		t.Fatal(err)
	}
	for _, side := range []string{"", "-wal"} { // 開いたまま写す（止まり方の悪かった保管庫と同じ形）
		b, err := os.ReadFile(live + side)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(src+side, b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// 前のリストアが途中で止まって残した物があっても、戻せる
	if err := os.WriteFile(data+".restoring", []byte("half"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := RestoreData(data, filepath.Join(dir, "backups"), src, t0); err != nil {
		t.Fatal(err)
	}
	if got := markOf(t, data); got != `{"id":"m","v":"last"}` {
		t.Fatalf("restored: %s", got)
	}
}

// 前のリストアが書き込みの途中で落ちて残した -journal が、次に選んだバックアップに書き戻されない
func TestRestoreIsNotMixedWithTheOneThatStopped(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	first, second, data := filepath.Join(dir, "first.db"), filepath.Join(dir, "second.db"), filepath.Join(dir, "data.db")
	withMark(t, data, "now").Close()
	withMark(t, first, "first").Close()
	withMark(t, second, "second").Close()
	work := filepath.Join(dir, "work.db")
	if err := copyBackupFile(first, work); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", work)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	for _, q := range []string{`PRAGMA journal_mode = DELETE`, `PRAGMA cache_size = 1`} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	// 小さなキャッシュからあふれさせ、書き込みの途中のファイルと -journal を、落ちたときの形で写す
	if _, err := tx.Exec(`UPDATE records SET body = '{"id":"m","v":"half"}'`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`CREATE TABLE filler AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200) SELECT randomblob(4000) AS b FROM n`); err != nil {
		t.Fatal(err)
	}
	for _, side := range []string{"", "-journal"} {
		if err := copyBackupFile(work+side, data+".restoring"+side); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := RestoreData(data, filepath.Join(dir, "backups"), second, t0); err != nil {
		t.Fatal(err)
	}
	if got := markOf(t, data); got != `{"id":"m","v":"second"}` {
		t.Fatalf("restored: %s", got)
	}
}

// 今すぐの分が取れていれば、古い物を消せなくても失敗にしない
func TestTakeNowSucceedsWhenOldBackupsCannotBeRemoved(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	s := withMark(t, filepath.Join(dir, "data.db"), "a")
	defer s.Close()
	dst := filepath.Join(dir, "backups")
	if err := os.MkdirAll(dst, 0o700); err != nil {
		t.Fatal(err)
	}
	old := BackupName(BackupDaily, t0.Add(-24*time.Hour), DataVersion())
	if err := os.WriteFile(filepath.Join(dst, old), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	usual := removeBackup
	t.Cleanup(func() { removeBackup = usual })
	refused := false
	removeBackup = func(string) error { refused = true; return errors.New("permission denied") }
	d, err := NewDailyBackups(s, func() BackupPolicy { return BackupPolicy{Dir: dst, Keep: 1} }, false)
	if err != nil {
		t.Fatal(err)
	}
	if e, err := d.TakeNow(t0); err != nil || e.Kind != BackupManual || !refused {
		t.Fatalf("taken = %+v, %v (removal refused: %v)", e, err, refused)
	}
}

// バックアップのあとに作ったページを、リストアしたあとに同じ id で作り直すと（アーカイブの取り込みなど）、版は前のデータの続きから
func TestAPageMadeAgainAfterRestoringContinuesItsVersions(t *testing.T) {
	sqliteOnly(t)
	// 今の形・消した物の版の表ができる前の形・一番古い形のデータを戻す（開くときに移し替わる）
	for _, form := range []int{DataVersion(), slices.Index(migrations, createGoneVersions), 1} {
		dir := t.TempDir()
		data, dst := filepath.Join(dir, "data.db"), filepath.Join(dir, "backups")
		src := filepath.Join(dir, "src.db")
		old, err := sql.Open("sqlite", src)
		if err != nil {
			t.Fatal(err)
		}
		if err := migrateTo(old, "", form); err != nil {
			t.Fatal(err)
		}
		old.Close()
		s := withMark(t, data, "now")
		for base := range int64(5) {
			if err := s.Apply(Batch{Pages: []RowWrite{row("p", base, `{"id":"p"}`)}}); err != nil {
				t.Fatal(err)
			}
		}
		if err := s.Apply(Batch{Pages: []RowWrite{row("q", 0, `{"id":"q"}`)}}); err != nil {
			t.Fatal(err)
		}
		if err := s.Apply(Batch{Pages: []RowWrite{{ID: "q", Base: 1, Removed: true}}}); err != nil {
			t.Fatal(err)
		}
		s.Close()
		if _, err := RestoreData(data, dst, src, t0.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		s, err = OpenSQLite(data)
		if err != nil {
			t.Fatal(err)
		}
		if err := s.Apply(Batch{Pages: []RowWrite{row("p", 0, `{"id":"p"}`), row("q", 0, `{"id":"q"}`)}}); err != nil {
			t.Fatal(err)
		}
		ps, err := s.Pages()
		s.Close()
		if err != nil {
			t.Fatal(err)
		}
		got := map[string]int64{}
		for _, p := range ps {
			got[p.ID] = p.Version
		}
		if got["p"] != 6 || got["q"] != 2 {
			t.Fatalf("form %d: versions made again = %v; want p 6 and q 2", form, got)
		}
	}
}

// 今のデータが壊れて開けなくても、リストアできる
func TestRestoreOverBrokenData(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	data, src, dst := filepath.Join(dir, "data.db"), filepath.Join(dir, "src.db"), filepath.Join(dir, "backups")
	withMark(t, src, "old").Close()
	if err := os.WriteFile(data, []byte(strings.Repeat("broken", 100)), 0o600); err != nil {
		t.Fatal(err)
	}
	before, err := RestoreData(data, dst, src, t0)
	if err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(before); err != nil || string(b) != strings.Repeat("broken", 100) {
		t.Fatalf("the broken data is not kept as it was: %d bytes, %v", len(b), err)
	}
	if got := markOf(t, data); got != `{"id":"m","v":"old"}` {
		t.Fatalf("restored: %s", got)
	}
	// 前の版が読めないので、どの版とも重ならない所から振る
	first := versionOfMark(t, data)
	if first <= topWhenUnreadable(t0) {
		t.Fatalf("version after restoring over broken data: %d", first)
	}
	// 書いてからまた壊れても、前の回に使った版とは重ならない
	s, err := OpenSQLite(data)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Apply(Batch{Records: []RecordWrite{{Subject: "x:mark", ID: "m", Body: []byte(`{"id":"m","v":"written after"}`), Base: first}}}); err != nil {
		t.Fatal(err)
	}
	s.Close()
	used := versionOfMark(t, data)
	if used <= first {
		t.Fatalf("version after writing: %d, not past %d", used, first)
	}
	if err := os.WriteFile(data, []byte(strings.Repeat("broken", 100)), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := RestoreData(data, dst, src, t0.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if v := versionOfMark(t, data); v <= used {
		t.Fatalf("version after restoring over broken data again: %d, not past %d", v, used)
	}
}

func versionOfMark(t *testing.T, path string) int64 {
	t.Helper()
	s, err := OpenSQLite(path)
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
			return r.Version
		}
	}
	return 0
}

// 写せなかったときは、空のファイルを残さない（残すと、バックアップの一覧に並ぶ）
func TestAFailedCopyLeavesNoFile(t *testing.T) {
	dir := t.TempDir()
	src, dst := filepath.Join(dir, "broken.db"), filepath.Join(dir, "copied.db")
	if err := os.WriteFile(src, []byte("this is not a database file at all, only some text"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := CopyData(src, dst); err == nil {
		t.Fatal("copied a broken file")
	}
	if _, err := os.Stat(dst); !os.IsNotExist(err) {
		t.Fatalf("stat = %v; want no file", err)
	}
}

// 在るファイルには写さず、中身を残す
func TestACopyDoesNotReplaceAFile(t *testing.T) {
	sqliteOnly(t)
	dir := t.TempDir()
	src, dst := filepath.Join(dir, "data.db"), filepath.Join(dir, "copied.db")
	withMark(t, src, "a").Close()
	if err := os.WriteFile(dst, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := CopyData(src, dst); err == nil {
		t.Fatal("copied over a file")
	}
	if b, err := os.ReadFile(dst); err != nil || string(b) != "mine" {
		t.Fatalf("the file = %q, %v", b, err)
	}
}

// ファイルをそのまま写せなかったときも、空のファイルを残さない。在るファイルは断り、消さない
func TestAFailedPlainCopyLeavesNoFile(t *testing.T) {
	dir := t.TempDir()
	src, dst := filepath.Join(dir, "none.db"), filepath.Join(dir, "copied.db")
	if err := copyBackupPrivately(src, dst); err == nil {
		t.Fatal("copied a file that is not there")
	}
	if _, err := os.Stat(dst); !os.IsNotExist(err) {
		t.Fatalf("stat = %v; want no file", err)
	}
	if err := os.WriteFile(dst, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := copyBackupPrivately(src, dst); err == nil {
		t.Fatal("copied over a file")
	}
	if b, err := os.ReadFile(dst); err != nil || string(b) != "mine" {
		t.Fatalf("the file = %q, %v", b, err)
	}
}

// 書き終えるまで、バックアップは一覧に出ず、残す数にも入らない（途中で止まると、途中の名前のファイルだけが残る）。書けなければ、何も残さない
func TestABackupIsListedOnlyWhenItIsWritten(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "backups")
	name := BackupName(BackupBeforeRestore, time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC), DataVersion())
	path, err := writeBackup(dir, name, func(path string) error {
		if err := os.WriteFile(path, []byte("half"), 0o600); err != nil {
			return err
		}
		if got := names(t, dir); len(got) != 0 {
			t.Errorf("listed while it is written: %v", got)
		}
		return nil
	})
	if err != nil || path != filepath.Join(dir, name) || !slices.Equal(names(t, dir), []string{name}) {
		t.Fatalf("writeBackup = %q, %v; listed %v", path, err, names(t, dir))
	}
	failed := errors.New("no room")
	if _, err := writeBackup(filepath.Join(dir, "other"), name, func(path string) error {
		_ = os.WriteFile(path, []byte("half"), 0o600)
		return failed
	}); !errors.Is(err, failed) {
		t.Fatalf("a failed write = %v", err)
	}
	if left, _ := os.ReadDir(filepath.Join(dir, "other")); len(left) != 0 {
		t.Errorf("a failed write left %v", left)
	}
}

// 「戻す前」と「移し替える前」のバックアップも、途中の名前に書く: 途中の名前に書けなければ、最後の名前にも何も置かない
func TestBackupsBeforeAChangeAreWrittenUnderThePartName(t *testing.T) {
	block := func(dir, name string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Join(dir, "."+name+partSuffix, "in-the-way"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	dir := t.TempDir()
	data, src, backups := filepath.Join(dir, "data.db"), filepath.Join(dir, "src.db"), filepath.Join(dir, "backups")
	withMark(t, data, "now").Close()
	withMark(t, src, "old").Close()
	now := time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC)
	block(backups, BackupName(BackupBeforeRestore, now, DataVersion()))
	if _, err := RestoreData(data, backups, src, now); err == nil {
		t.Error("restored without the backup before it")
	}
	if got := names(t, backups); len(got) != 0 {
		t.Errorf("listed %v", got)
	}
	db, err := sql.Open("sqlite", data)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	forms := filepath.Join(dir, "forms")
	for s := -10; s < 30; s++ { // 名前の時刻は今なので、前後の分を塞ぐ（時計は少し戻ることがある）
		block(forms, BackupName(BackupBeforeForm, time.Now().Add(time.Duration(s)*time.Second), 1))
	}
	if err := backupBeforeMigrate(db, forms, 1); err == nil {
		t.Error("backed up under the last name at once")
	}
	if got := names(t, forms); len(got) != 0 {
		t.Errorf("listed %v", got)
	}
}

// 途中で止まって残った書きかけのバックアップ（と付き物）だけを消す。名前を付け終えた物・ほかのファイル・今書いているかもしれない新しい物は残す
func TestOnlyOldUnfinishedBackupsAreRemoved(t *testing.T) {
	dir, now := t.TempDir(), time.Now()
	old := BackupName(BackupBeforeRestore, now.Add(-48*time.Hour), 1)
	writing := "." + BackupName(BackupDaily, now, 1) + partSuffix
	kept := []string{old, "." + old, ".notes.part", old + partSuffix, "notes.txt"}
	for _, name := range append([]string{"." + old + partSuffix, "." + old + partSuffix + "-journal", writing}, kept...) {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		if name != writing {
			if err := os.Chtimes(path, now, now.Add(-48*time.Hour)); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := RemoveUnfinishedBackups(dir, now); err != nil {
		t.Fatal(err)
	}
	left := []string{}
	files, _ := os.ReadDir(dir)
	for _, f := range files {
		left = append(left, f.Name())
	}
	want := append(kept, writing)
	slices.Sort(left)
	slices.Sort(want)
	if !slices.Equal(left, want) {
		t.Errorf("left %v, want %v", left, want)
	}
	if err := RemoveUnfinishedBackups(filepath.Join(dir, "none"), now); err != nil {
		t.Errorf("no folder: %v", err)
	}
}
