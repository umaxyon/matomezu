package server

// バックアップ: 利用者は、画面でバックアップを並べ、今すぐ取り、選んだ物にリストアし、設定（毎日の分を取るか・残す数・置き場）を変えられる。口は SetBackups で渡す（無ければ画面から扱えない）。
// 戻す物として画面から受けるのは、一覧の中の名前だけで、パスは受けない（ファイルは常駐が一覧から組む）

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// Backups は、バックアップの口。Dir は置き場、DefaultDir は既定の置き場、Take は今すぐの分を取り、Restore は置き場のファイル path にリストアする。
// Settings はバックアップの設定（データの外に持つ）を読み、Configure は書く
// （置き場に書けなければ storage.ErrBackupsDirNotWritable を包んで返し、何も変えない）
type Backups struct {
	// Database は、常駐が使う データベースの接続文字列（パスワードは伏せた物。画面は見せるだけ）
	Database   string
	Dir        func() string
	DefaultDir string
	Take       func(now time.Time) (storage.BackupEntry, error)
	// Restore は、データをファイル path にリストアし、終わるまで待つ（入れ替えるときは、この常駐を止める）
	Restore   func(path string) error
	Settings  func() (BackupSettings, error)
	Configure func(BackupSettings) error
}

// BackupDaily は、毎日の分を取るか
type BackupDaily string

const (
	BackupDailyOn  BackupDaily = "on"
	BackupDailyOff BackupDaily = "off"
)

// BackupSettings は、常駐の口（Backups の Settings・Configure）で渡す、バックアップの設定の全部。Dir は置き場（空なら既定）
type BackupSettings struct {
	Daily BackupDaily
	Keep  int
	Dir   string
}

// backupChange は、画面が変えるバックアップの設定。送られなかった項目は nil（そのまま）。Dir の空は既定の置き場に戻す
type backupChange struct {
	Daily *BackupDaily `json:"daily"`
	Keep  *int         `json:"keep"`
	Dir   *string      `json:"dir"`
}

func (c backupChange) valid() bool {
	return (c.Daily == nil || *c.Daily == BackupDailyOn || *c.Daily == BackupDailyOff) && (c.Keep == nil || *c.Keep >= 1)
}

// changeBackups は、今の設定に c を重ねて書く（変わらなければ書かない）。続けて届いた物が互いを元に戻さないよう、読んでから書くまでを 1 つずつ行う
func (h *Hub) changeBackups(b *Backups, c backupChange) error {
	h.backupsChanging.Lock()
	defer h.backupsChanging.Unlock()
	now, err := b.Settings()
	if err != nil {
		return err
	}
	set := now
	if c.Daily != nil {
		set.Daily = *c.Daily
	}
	if c.Keep != nil {
		set.Keep = *c.Keep
	}
	if c.Dir != nil {
		set.Dir = *c.Dir
	}
	if set.Dir == b.DefaultDir {
		set.Dir = ""
	}
	if set == now {
		return nil
	}
	return b.Configure(set)
}

// SetBackups は、バックアップの口を渡す
func (h *Hub) SetBackups(b Backups) {
	h.backups.Store(&b)
}

// BackupEntry は、画面に見せるバックアップの 1 つ。Newer は、新しい matomezu が取った物（戻せない）
type BackupEntry struct {
	Name  string    `json:"name"`
	Kind  string    `json:"kind"`
	At    time.Time `json:"at"`
	Size  int64     `json:"size"`
	Newer bool      `json:"newer"`
}

// BackupList は、バックアップの設定と、今の置き場 Dir と既定の置き場 DefaultDir と、置き場にあるバックアップ（新しい順）
type BackupList struct {
	Database   string        `json:"database"`
	Daily      BackupDaily   `json:"daily"`
	Keep       int           `json:"keep"`
	Dir        string        `json:"dir"`
	DefaultDir string        `json:"defaultDir"`
	Entries    []BackupEntry `json:"entries"`
	// RestoreFailed は、画面から頼んだリストアが入れ替えられずに終わった（この常駐が立ってから。次にリストアを頼むまで）
	RestoreFailed bool `json:"restoreFailed"`
}

func (h *Hub) backupList(b *Backups) (BackupList, error) {
	set, err := b.Settings()
	if err != nil {
		return BackupList{}, err
	}
	dir := b.Dir()
	all, err := storage.ListBackups(dir)
	if err != nil {
		return BackupList{}, err
	}
	list := BackupList{Database: b.Database, Daily: set.Daily, Keep: set.Keep, Dir: dir, DefaultDir: b.DefaultDir, Entries: make([]BackupEntry, 0, len(all)), RestoreFailed: h.restoreFailed.Load()}
	for _, e := range all {
		list.Entries = append(list.Entries, BackupEntry{Name: e.Name, Kind: e.Kind, At: e.At, Size: e.Size, Newer: e.Form > storage.DataVersion()})
	}
	return list, nil
}

func (o Options) backupRoutes(mux *lanRoutes) {
	need := func(w http.ResponseWriter) *Backups {
		b := o.Hub.backups.Load()
		if b == nil {
			http.Error(w, "backups are not available", http.StatusNotFound)
		}
		return b
	}
	mux.Handle("GET /api/backup", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		b := need(w)
		if b == nil {
			return
		}
		list, err := o.Hub.backupList(b)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, list)
	}))
	mux.Handle("POST /api/backup/take", o.screen(func(w http.ResponseWriter, _ *http.Request) {
		b := need(w)
		if b == nil {
			return
		}
		if _, err := b.Take(time.Now()); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		list, err := o.Hub.backupList(b)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, list)
	}))
	mux.Handle("POST /api/backup/settings", o.screen(func(w http.ResponseWriter, r *http.Request) {
		var body backupChange
		if !readJSON(w, r, &body) {
			return
		}
		b := need(w)
		if b == nil {
			return
		}
		if !body.valid() {
			http.Error(w, "bad backup settings", http.StatusBadRequest)
			return
		}
		if err := o.Hub.changeBackups(b, body); errors.Is(err, storage.ErrBackupsDirNotWritable) {
			writeJSON(w, map[string]any{"ok": false, "reason": "not-writable"})
			return
		} else if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		list, err := o.Hub.backupList(b)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"ok": true, "backups": list})
	}))
	mux.Handle("POST /api/backup/restore", o.screen(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name string `json:"name"`
		}
		if !readJSON(w, r, &body) {
			return
		}
		b := need(w)
		if b == nil {
			return
		}
		dir := b.Dir()
		all, err := storage.ListBackups(dir)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		i := slices.IndexFunc(all, func(e storage.BackupEntry) bool { return e.Name == body.Name })
		if i < 0 {
			writeJSON(w, map[string]any{"ok": false, "reason": "unknown"})
			return
		}
		if all[i].Form > storage.DataVersion() {
			writeJSON(w, map[string]any{"ok": false, "reason": "newer"})
			return
		}
		o.Hub.restoreFailed.Store(false)
		// この常駐を止める前に失敗したなら、立て直しが無いので、ここで伝える
		go func(path string) {
			if err := b.Restore(path); err != nil {
				fmt.Fprintln(os.Stderr, "restore:", err)
				o.Hub.restoreFailed.Store(true)
			}
		}(all[i].Path(dir))
		writeJSON(w, map[string]any{"ok": true})
	}))
	// matomezu restore が入れ替えられずに常駐を立て直したとき、立て直した常駐に伝える（窓は一覧で知る）
	mux.Handle("POST /api/backup/restore-failed", o.auth(func(w http.ResponseWriter, _ *http.Request) {
		o.Hub.restoreFailed.Store(true)
		writeJSON(w, map[string]any{})
	}))
}

// TellRestored は、データを時点 at のデータにリストアして立て直した常駐が、参加中の AI に、そのあとの作業はデータに無いと知らせる
func (h *Hub) TellRestored(at time.Time) {
	h.mu.Lock()
	defer h.mu.Unlock()
	line := hostLine(restoredText(at))
	for id := range h.joinedParticipantsHeld() {
		h.enqueueWake(wakeItem{participant: id, kind: wakeHost, line: line})
	}
}

// NoteRestoredDepartures は、リストアの前のデータ before（読むだけ）で受け入れ済みだった参加者のうち、リストアしたデータに無い参加者を、
// 外れた参加者として記録する（その会話に 1 度だけ伝える。at はリストアしたバックアップの時点）。今のデータの会話に結ばれたセッションは記録しない
func (h *Hub) NoteRestoredDepartures(before storage.Storage, at time.Time) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	subject, workrooms := h.roles["participants"], h.roles["workrooms"]
	if subject == "" {
		return nil
	}
	records, err := before.Records()
	if err != nil {
		return err
	}
	gone := []participantRecord{}
	rooms := map[string]string{}
	for _, r := range records {
		switch r.Subject {
		case subject:
			var p participantRecord
			if json.Unmarshal(r.Body, &p) != nil || !p.accepted() {
				continue
			}
			if _, now := h.recordTables[subject][p.ID]; !now {
				gone = append(gone, p)
			}
		case workrooms:
			var w workroomRecord
			if json.Unmarshal(r.Body, &w) == nil {
				rooms[w.ID] = w.Name
			}
		}
	}
	if len(gone) == 0 {
		return nil
	}
	notes := map[string]participantNote{}
	if body, err := before.ParticipantNotes(user); err != nil {
		return err
	} else if body != nil {
		if err := json.Unmarshal(body, &notes); err != nil {
			return err
		}
	}
	when := storage.Stamp(at)
	for _, p := range gone {
		// その会話が、リストアしたデータでも参加（要求）中なら伝えない
		h.addDepartureHeld(departure{Participant: p.ID, Workroom: rooms[p.Workroom], Why: departRestored, At: when}, notes[p.ID])
	}
	h.saveDeparturesHeld()
	return nil
}

func restoredText(at time.Time) string {
	when := "an earlier backup"
	if !at.IsZero() {
		when = "the backup taken at " + at.UTC().Format(time.RFC3339)
	}
	return "The user restored matomezu's data to " + when + ": what was done in matomezu after that (pages, records, notes, messages) is not in the data any more, though your conversation and memory still have it. " +
		"Read again what you work on before you change anything, and tell the user what you had done after that time that is lost."
}
