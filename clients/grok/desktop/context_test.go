package desktop

import (
	"database/sql"
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// rootBlob は、アプリの根の形（長さ・JSON・protobuf）。量の項目の前後に、ほかの項目を挟む
func rootBlob(used, limit uint64) []byte {
	details := binary.AppendUvarint([]byte{1 << 3}, used)
	details = binary.AppendUvarint(append(details, 2<<3), limit)
	details = append(details, 3<<3|2, 2, 8, 9) // 内訳。中の数を量と取り違えない
	head := `{"version":1}`
	b := binary.LittleEndian.AppendUint32(nil, uint32(len(head)))
	b = append(b, head...)
	b = append(b, 9<<3|2, 1, 'x', 5<<3|2, byte(len(details)))
	b = append(b, details...)
	return append(b, 10<<3, 1, 11<<3|5, 0, 0, 0, 0, 12<<3|1, 0, 0, 0, 0, 0, 0, 0, 0)
}

// record は、会話 C の記録を作り、アプリのように書く側の接続を開いたまま返す（書いた物は WAL に残る）
func record(t *testing.T, home, manifest string, root []byte) *sql.DB {
	t.Helper()
	dir := filepath.Join(home, ".grok", "agent-host-daemon", "sessions", "C")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "session.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = db.Close() })
	for _, q := range []string{
		"PRAGMA journal_mode = WAL", "PRAGMA wal_autocheckpoint = 0",
		"CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)",
		"CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)",
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	put(t, db, manifest, root)
	return db
}

func put(t *testing.T, db *sql.DB, manifest string, root []byte) {
	t.Helper()
	if _, err := db.Exec("INSERT INTO ItemTable VALUES (?, ?)", rootManifestKey, manifest); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO cursorDiskKV VALUES (?, ?)", rootKeyPrefix+"ab", root); err != nil {
		t.Fatal(err)
	}
}

const manifestAB = `{"manifestVersion":2,"latestRootBlobIdHex":"ab"}`

// アプリが記録を開いて書いている間も、最新の量と上限を読む。書きかけ（確定していない）の値は読まず、アプリの書き込みも止めない
func TestReadContextUseWhileTheAppWrites(t *testing.T) {
	home := t.TempDir()
	db := record(t, home, manifestAB, rootBlob(1000, 256000))
	if got, want := ReadContextUse(home, "C"), (aiwire.ContextUse{Used: 1000, AIScale: 256000}); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	put(t, db, manifestAB, rootBlob(198011, 256000))
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec("INSERT INTO cursorDiskKV VALUES (?, ?)", rootKeyPrefix+"ab", rootBlob(5, 6)); err != nil {
		t.Fatal(err)
	}
	if got, want := ReadContextUse(home, "C"), (aiwire.ContextUse{Used: 198011, AIScale: 256000}); got != want {
		t.Fatalf("while writing: got %+v, want %+v", got, want)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

// 量だけ読めて上限が無ければ、ほかの AI と同じ共通の目安を使う
func TestReadContextUseWithoutALimit(t *testing.T) {
	home := t.TempDir()
	record(t, home, manifestAB, rootBlob(1000, 0))
	if got, want := ReadContextUse(home, "C"), agenthook.WithScale(1000, 0); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

// 空白や URI で意味を持つ字の入ったパス・Windows のドライブのパスも、同じファイルを指す
func TestReadOnlyURI(t *testing.T) {
	home := filepath.Join(t.TempDir(), "a b#c%20d")
	record(t, home, manifestAB, rootBlob(1000, 256000))
	if got := ReadContextUse(home, "C"); got.Used != 1000 {
		t.Fatalf("got %+v", got)
	}
	if got, want := readOnlyURI("C:/Users/a b/x.sqlite"), "file:///C:/Users/a%20b/x.sqlite?"; !strings.HasPrefix(got, want) {
		t.Fatalf("got %s, want %s…", got, want)
	}
}

// 知らない形の記録・無い会話では、違う値を出さず、読めないとする
func TestReadContextUseGivesNothingForAnUnknownShape(t *testing.T) {
	good := rootBlob(1000, 256000)
	for name, c := range map[string]struct {
		manifest string
		root     []byte
	}{
		"another version":  {`{"manifestVersion":3,"latestRootBlobIdHex":"ab"}`, good},
		"no root":          {`{"manifestVersion":2,"latestRootBlobIdHex":"cd"}`, good},
		"broken manifest":  {`{`, good},
		"cut root":         {manifestAB, good[:len(good)-3]},
		"head too long":    {manifestAB, append([]byte{255, 255, 255, 255}, good[4:]...)},
		"head is not JSON": {manifestAB, append([]byte{1, 0, 0, 0}, good[4:]...)},
		"no used":          {manifestAB, rootBlob(0, 256000)},
		"empty":            {manifestAB, []byte{}},
	} {
		t.Run(name, func(t *testing.T) {
			home := t.TempDir()
			record(t, home, c.manifest, c.root)
			if got := ReadContextUse(home, "C"); got != agenthook.NoContextUse {
				t.Fatalf("got %+v", got)
			}
		})
	}
	home := t.TempDir()
	for _, session := range []string{"", "..", "none", "../C"} {
		if got := ReadContextUse(home, session); got != agenthook.NoContextUse {
			t.Fatalf("%q: got %+v", session, got)
		}
	}
}

// 記録がふさがっていても、フックを長く待たせない
func TestReadContextUseGivesUpOnALockedRecord(t *testing.T) {
	home := t.TempDir()
	db := record(t, home, manifestAB, rootBlob(1000, 256000))
	for _, q := range []string{"PRAGMA journal_mode = DELETE", "BEGIN EXCLUSIVE"} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	start := time.Now()
	if got := ReadContextUse(home, "C"); got != agenthook.NoContextUse {
		t.Fatalf("got %+v", got)
	}
	if took := time.Since(start); took > 2*contextReadMost {
		t.Fatalf("took %v", took)
	}
}
