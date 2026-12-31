package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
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
	restored := make(chan string, 2)
	h.SetBackups(Backups{
		Database: "sqlite:///vault/data.db",
		Dir:      func() string { return dir },
		Take: func(now time.Time) (storage.BackupEntry, error) {
			name := storage.BackupName(storage.BackupManual, now, storage.DataVersion())
			return storage.BackupEntry{Name: name}, os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600)
		},
		Restore: func(path string) error {
			restored <- path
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
		body, err := json.Marshal(map[string]string{"name": name})
		if err != nil {
			t.Fatal(err)
		}
		if _, got := send(t, "POST", s.URL+"/api/backup/restore", string(body), nil); got != `{"ok":false,"reason":"unknown"}` {
			t.Fatalf("restore %q = %s", name, got)
		}
	}
	if _, got := send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+list[0].Name+`"}`, nil); got != `{"ok":true}` {
		t.Fatalf("restore = %s", got)
	}
	if want, got := filepath.Join(dir, list[0].Name), <-restored; got != want {
		t.Fatalf("restored = %s, want %s", got, want)
	}
	// 入れ替えられずに立て直したと matomezu restore が伝えたら一覧に出し、次にリストアを頼めば消す
	if _, got := send(t, "GET", s.URL+"/api/backup", "", nil); !strings.Contains(got, `"restoreFailed":false`) || !strings.Contains(got, `"database":"sqlite:///vault/data.db"`) {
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

// 常駐を止める前にリストアできずに終わったら（壊れたバックアップなど）、立て直しが無くても一覧に出す
func TestRestoreThatFailsBeforeStoppingTheServerIsTold(t *testing.T) {
	t.Parallel()
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	dir := t.TempDir()
	name := storage.BackupName(storage.BackupManual, time.Now(), storage.DataVersion())
	if err := os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	h.SetBackups(Backups{
		Dir:      func() string { return dir },
		Restore:  func(string) error { return errors.New("file is not a database") },
		Settings: func() (BackupSettings, error) { return BackupSettings{Daily: BackupDailyOn, Keep: 7}, nil },
	})
	if _, got := send(t, "POST", s.URL+"/api/backup/restore", `{"name":"`+name+`"}`, nil); got != `{"ok":true}` {
		t.Fatalf("restore = %s", got)
	}
	var got string
	for range 100 {
		if _, got = send(t, "GET", s.URL+"/api/backup", "", nil); strings.Contains(got, `"restoreFailed":true`) {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("list = %s", got)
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

// 送られた項目だけを変える。無い置き場はそのままで、空の置き場は既定に戻す
func TestBackupSettingsChangeOnlyWhatIsSent(t *testing.T) {
	t.Parallel()
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	set := BackupSettings{Daily: BackupDailyOn, Keep: 7, Dir: "/elsewhere"}
	h.SetBackups(Backups{
		Dir:        func() string { return "/default" },
		DefaultDir: "/default",
		Settings:   func() (BackupSettings, error) { return set, nil },
		Configure:  func(next BackupSettings) error { set = next; return nil },
	})
	for _, c := range []struct {
		body string
		want BackupSettings
	}{
		{`{"keep":30}`, BackupSettings{Daily: BackupDailyOn, Keep: 30, Dir: "/elsewhere"}},
		{`{"daily":"off"}`, BackupSettings{Daily: BackupDailyOff, Keep: 30, Dir: "/elsewhere"}},
		{`{"dir":""}`, BackupSettings{Daily: BackupDailyOff, Keep: 30}},
	} {
		if _, got := send(t, "POST", s.URL+"/api/backup/settings", c.body, nil); !strings.Contains(got, `"ok":true`) || set != c.want {
			t.Fatalf("%s = %s, %+v", c.body, got, set)
		}
	}
	if code, _ := send(t, "POST", s.URL+"/api/backup/settings", `{"keep":0}`, nil); code != 400 {
		t.Fatalf("bad keep = %d", code)
	}
}

// 前の変更を書いている間に別の項目の変更が届いても、両方が残る
func TestBackupSettingsKeepChangesMadeAtOnce(t *testing.T) {
	t.Parallel()
	s, h := serveStore(t, filepath.Join(t.TempDir(), "data.db"))
	var mu sync.Mutex
	set := BackupSettings{Daily: BackupDailyOn, Keep: 7}
	entered, let := make(chan struct{}, 2), make(chan struct{})
	read := make(chan struct{}, 8)
	h.SetBackups(Backups{
		Dir:        func() string { return "/default" },
		DefaultDir: "/default",
		Settings: func() (BackupSettings, error) {
			mu.Lock()
			defer mu.Unlock()
			read <- struct{}{}
			return set, nil
		},
		Configure: func(next BackupSettings) error {
			entered <- struct{}{}
			<-let
			mu.Lock()
			defer mu.Unlock()
			set = next
			return nil
		},
	})
	var wg sync.WaitGroup
	post := func(body string) { wg.Go(func() { send(t, "POST", s.URL+"/api/backup/settings", body, nil) }) }
	post(`{"keep":30}`)
	<-entered
	<-read
	post(`{"daily":"off"}`)
	// 鍵が無ければ、2 つ目は 1 つ目を書き終える前の設定を読む。鍵があれば読まないので、少しだけ待って進める
	select {
	case <-read:
	case <-time.After(300 * time.Millisecond):
	}
	close(let)
	wg.Wait()
	if set != (BackupSettings{Daily: BackupDailyOff, Keep: 30}) {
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

// 前の毎日の分のあとに何も書いていなければ、常駐の起動は書き込みを始めない（書くと、何も変わらない日にも毎日の分を取り、残す数の枠を同じ中身で使う）
func TestStartingWritesNothingWhenNothingChanged(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, boxed)
	_, first := joinWorld(t, store)
	c := first.Join("")
	// 索引キーと探す文字を持つレコード（起動のたびに入れ直す物）
	if done, err := first.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/taskboard:project-add", `{"name":"P","prefix":"P-"}`, nil, "p1"),
		step("@matomezu/taskboard:ticket-add", `{"project":"p1","name":"widget","lane":"unsorted"}`, nil, "t1"),
	}, Client: c.id, Seq: 1}); err != nil || !done.OK {
		t.Fatalf("project and ticket = %+v, %v", done, err)
	}
	first.CloseAll()
	dir := t.TempDir()
	if _, err := storage.TakeBackup(store, dir, storage.BackupDaily, time.Now()); err != nil {
		t.Fatal(err)
	}
	before, err := store.Changes()
	if err != nil {
		t.Fatal(err)
	}
	joinWorld(t, store)
	if after, err := store.Changes(); err != nil || after != before {
		t.Errorf("rows written = %d -> %d, %v", before, after, err)
	}
	if written, err := storage.WrittenSinceBackup(store, dir); err != nil || written {
		t.Errorf("written since the backup = %v, %v", written, err)
	}
}
