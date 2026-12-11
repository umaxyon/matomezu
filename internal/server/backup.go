package server

// バックアップ: 利用者は、画面でバックアップを並べ、今すぐ取り、選んだ物にリストアし、設定（毎日の分を取るか・残す数・置き場）を変えられる。口は SetBackups で渡す（無ければ画面から扱えない）。
// 戻す物として画面から受けるのは、一覧の中の名前だけで、パスは受けない（ファイルは常駐が一覧から組む）

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// Backups は、バックアップの口。Dir は置き場、DefaultDir は既定の置き場、Take は今すぐの分を取り、Restore は置き場のファイル path にリストアし始める
// （常駐を止めて立て直すので、終わりは待たない）。Settings はバックアップの設定（データの外に持つ）を読み、Configure は書く
// （置き場に書けなければ storage.ErrBackupsDirNotWritable を包んで返し、何も変えない）
type Backups struct {
	Dir        func() string
	DefaultDir string
	Take       func(now time.Time) (storage.BackupEntry, error)
	Restore    func(path string) error
	Settings   func() (BackupSettings, error)
	Configure  func(BackupSettings) error
}

// BackupDaily は、毎日の分を取るか
type BackupDaily string

const (
	BackupDailyOn  BackupDaily = "on"
	BackupDailyOff BackupDaily = "off"
)

// BackupSettings は、画面とやり取りするバックアップの設定。Dir は置き場（空なら既定）
type BackupSettings struct {
	Daily BackupDaily `json:"daily"`
	Keep  int         `json:"keep"`
	Dir   string      `json:"dir"`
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
	list := BackupList{Daily: set.Daily, Keep: set.Keep, Dir: dir, DefaultDir: b.DefaultDir, Entries: make([]BackupEntry, 0, len(all)), RestoreFailed: h.restoreFailed.Load()}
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
		var body BackupSettings
		if !readJSON(w, r, &body) {
			return
		}
		b := need(w)
		if b == nil {
			return
		}
		if body.Daily != BackupDailyOn && body.Daily != BackupDailyOff || body.Keep < 1 {
			http.Error(w, "bad backup settings", http.StatusBadRequest)
			return
		}
		if body.Dir == b.DefaultDir {
			body.Dir = ""
		}
		if err := b.Configure(body); errors.Is(err, storage.ErrBackupsDirNotWritable) {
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
		if err := b.Restore(all[i].Path(dir)); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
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

// reasonBackupFailed は、行う前にバックアップを取るアクションで、バックアップが取れなかった断り
const reasonBackupFailed = "backup-failed"

// backUpBefore は、行う前にバックアップを取るアクションのために、きっかけ「消す前」のバックアップを取る（自動では消さない。h.mu を持って呼ぶ）
func (h *Hub) backUpBefore() error {
	b := h.backups.Load()
	if b == nil {
		return errors.New("there is no folder for the backups")
	}
	_, err := storage.TakeBackup(h.store, b.Dir(), storage.BackupBeforeDelete, time.Now())
	return err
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
		var sessions []string
		for _, s := range []string{notes[p.ID].SessionID, notes[p.ID].WakeSession} {
			if s != "" && !slices.Contains(sessions, s) {
				sessions = append(sessions, s)
			}
		}
		// その会話が、リストアしたデータでも参加（要求）中なら伝えない
		if len(sessions) > 0 && !slices.ContainsFunc(sessions, func(s string) bool { return !h.sessionSittingHeld(s) }) {
			continue
		}
		h.departures = slices.DeleteFunc(h.departures, func(o departure) bool {
			return o.Participant == p.ID || slices.ContainsFunc(o.Sessions, func(x string) bool { return slices.Contains(sessions, x) })
		})
		h.departures = append(h.departures, departure{Participant: p.ID, Sessions: sessions, Workroom: rooms[p.Workroom], Why: departRestored, At: when})
	}
	if over := len(h.departures) - departuresMax; over > 0 {
		h.departures = slices.Delete(h.departures, 0, over)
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
