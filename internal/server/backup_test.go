package server

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 画面から戻す物は、今の置き場の一覧の中の名前だけで選び、ファイルは常駐が置き場から組む（パスの形の名前は断る）
func TestRestoreTakesOnlyANameInTheList(t *testing.T) {
	t.Parallel()
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	dir := t.TempDir()
	var restored []string
	h.SetBackups(Backups{
		Dir: func() string { return dir },
		Take: func(now time.Time) (storage.BackupEntry, error) {
			name := storage.BackupName(storage.BackupManual, now, storage.DataVersion())
			return storage.BackupEntry{Name: name}, os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600)
		},
		Restore: func(path string) error {
			restored = append(restored, path)
			return nil
		},
		Settings:  func() (BackupSettings, error) { return BackupSettings{Daily: BackupDailyOn, Keep: 7}, nil },
		Configure: func(BackupSettings) error { return nil },
	})
	if _, got := send(t, "GET", s.URL+"/api/backup", "", nil); !strings.Contains(got, `"entries":[]`) {
		t.Fatalf("list = %s", got)
	}
	_, got := send(t, "POST", s.URL+"/api/backup/take", "{}", nil)
	if !strings.Contains(got, `"kind":"manual"`) || !strings.Contains(got, `"newer":false`) {
		t.Fatalf("take = %s", got)
	}
	list, err := storage.ListBackups(dir)
	if err != nil || len(list) != 1 {
		t.Fatalf("backups = %v, %v", list, err)
	}
	for _, name := range []string{"../data.db", filepath.Join(dir, list[0].Name), "daily-20200101-000000-v1.db"} {
		if _, got := send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+name+`"}`, nil); got != `{"ok":false,"reason":"unknown"}` {
			t.Fatalf("restore %q = %s", name, got)
		}
	}
	if _, got := send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+list[0].Name+`"}`, nil); got != `{"ok":true}` {
		t.Fatalf("restore = %s", got)
	}
	if want := filepath.Join(dir, list[0].Name); len(restored) != 1 || restored[0] != want {
		t.Fatalf("restored = %v, want %s", restored, want)
	}
	// 入れ替えられずに立て直したと matomezu restore が伝えたら一覧に出し、次にリストアを頼めば消す
	if _, got := send(t, "GET", s.URL+"/api/backup", "", nil); !strings.Contains(got, `"restoreFailed":false`) {
		t.Fatalf("list = %s", got)
	}
	send(t, "POST", s.URL+"/api/backup/restore-failed", "", map[string]string{"Authorization": "Bearer secret"})
	if _, got := send(t, "GET", s.URL+"/api/backup", "", nil); !strings.Contains(got, `"restoreFailed":true`) {
		t.Fatalf("list after the failure = %s", got)
	}
	send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+list[0].Name+`"}`, nil)
	if _, got := send(t, "GET", s.URL+"/api/backup", "", nil); !strings.Contains(got, `"restoreFailed":false`) {
		t.Fatalf("list after asking again = %s", got)
	}
}

// 置き場に書けなければ、設定を変えずに断る。既定の置き場は空（既定）として書く
func TestBackupSettingsRefuseAFolderThatCannotBeWritten(t *testing.T) {
	t.Parallel()
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	set := BackupSettings{Daily: BackupDailyOn, Keep: 7}
	h.SetBackups(Backups{
		Dir:        func() string { return "/default" },
		DefaultDir: "/default",
		Settings:   func() (BackupSettings, error) { return set, nil },
		Configure: func(next BackupSettings) error {
			if next.Dir == "/nowhere" {
				return fmt.Errorf("%w: denied", storage.ErrBackupsDirNotWritable)
			}
			set = next
			return nil
		},
	})
	if _, got := send(t, "POST", s.URL+"/api/backup/settings", `{"daily":"off","keep":3,"dir":"/nowhere"}`, nil); got != `{"ok":false,"reason":"not-writable"}` {
		t.Fatalf("not writable = %s", got)
	}
	if set.Daily != BackupDailyOn || set.Keep != 7 {
		t.Fatalf("changed on a refusal: %+v", set)
	}
	if code, _ := send(t, "POST", s.URL+"/api/backup/settings", `{"daily":"maybe","keep":3,"dir":""}`, nil); code != 400 {
		t.Fatalf("bad daily = %d", code)
	}
	if _, got := send(t, "POST", s.URL+"/api/backup/settings", `{"daily":"off","keep":3,"dir":"/default"}`, nil); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("settings = %s", got)
	}
	if set != (BackupSettings{Daily: BackupDailyOff, Keep: 3}) {
		t.Fatalf("settings = %+v", set)
	}
}

// リストアして立て直した常駐は、参加中の AI に、その時点より後の作業はデータに無いと知らせる
func TestTellRestoredTellsTheJoinedAIs(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	header := joinedAI(t, s)
	id := header[aiwire.ParticipantHeader]
	h.TellRestored(time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC))
	h.mu.Lock()
	defer h.mu.Unlock()
	q := h.wakeQueue[id]
	if len(q) == 0 || !strings.Contains(q[len(q)-1].line, "restored matomezu's data to the backup taken at 2026-12-01T09:00:00Z") {
		t.Fatalf("queue = %+v", q)
	}
}

// リストアの前に参加していて、リストアしたデータに無い AI は、外れた参加者として記録し、その会話に 1 度だけリストアのことを伝える。
// リストアしたデータにも居る AI は記録しない
func TestNoteRestoredDeparturesTellsTheAIsTheDataDoesNotHave(t *testing.T) {
	t.Parallel()
	s, h := joinWorld(t, joinStore(t))
	id := joinedAI(t, s)[aiwire.ParticipantHeader]
	at := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	if err := h.NoteRestoredDepartures(h.store, at); err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	if i := h.departureOfParticipantHeld(id); i >= 0 {
		h.mu.Unlock()
		t.Fatalf("an AI the restored data has is noted: %+v", h.departures[i])
	}
	// リストアしたデータに参加者のレコードが無い
	delete(h.recordTables[h.roles["participants"]], id)
	h.mu.Unlock()
	if err := h.NoteRestoredDepartures(h.store, at); err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	text := h.tellDepartureHeld(h.departureOfParticipantHeld(id))
	if !strings.Contains(text, "restored matomezu's data to the backup taken at 2026-12-01T09:00:00.000Z") || !strings.Contains(text, "not-joined") {
		t.Fatalf("text = %q", text)
	}
	if again := h.tellDepartureHeld(h.departureOfParticipantHeld(id)); again != "" {
		t.Fatalf("told twice: %q", again)
	}
}

// 行う前にバックアップを取ると名乗ったアクション（プロジェクトを消す）は、書く前に「消す前」のバックアップを取る。取れなければ何も変えずに断る
func TestRemovingAProjectBacksUpFirst(t *testing.T) {
	t.Parallel()
	hub, _ := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	dir := filepath.Join(t.TempDir(), "backups")
	hub.SetBackups(Backups{Dir: func() string { return dir }})
	c := hub.Join("")
	var seq int64
	perform := func(action, args string, on *engine.On) Performed {
		t.Helper()
		seq++
		done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step(action, args, on, fmt.Sprintf("x%d", seq))}, Client: c.id, Seq: seq})
		if err != nil {
			t.Fatal(err)
		}
		return done
	}
	if done := perform("@matomezu/taskboard:project-add", `{"name":"P","prefix":"P-"}`, nil); !done.OK {
		t.Fatalf("add = %+v", done)
	}
	project := &engine.On{Record: "x1"}
	if done := perform("@matomezu/taskboard:project-close", `{}`, project); !done.OK {
		t.Fatalf("close = %+v", done)
	}
	// 閉じるだけでは取らない
	if list, _ := storage.ListBackups(dir); len(list) != 0 {
		t.Fatalf("backups after close = %+v", list)
	}
	// 置き場に書けなければ断り、プロジェクトは残る
	os.WriteFile(dir, []byte("x"), 0o600)
	if done := perform("@matomezu/taskboard:project-remove", `{}`, project); done.OK || done.Reason != reasonBackupFailed {
		t.Fatalf("remove without a folder = %+v", done)
	}
	if _, ok := hub.recordTables["@matomezu/taskboard:project"]["x1"]; !ok {
		t.Fatal("the project is gone though the backup failed")
	}
	os.Remove(dir)
	if done := perform("@matomezu/taskboard:project-remove", `{}`, project); !done.OK {
		t.Fatalf("remove = %+v", done)
	}
	list, err := storage.ListBackups(dir)
	if err != nil || len(list) != 1 || list[0].Kind != storage.BackupBeforeDelete {
		t.Fatalf("backups = %+v, %v", list, err)
	}
	if _, ok := hub.recordTables["@matomezu/taskboard:project"]["x1"]; ok {
		t.Fatal("the project is still there")
	}
}
