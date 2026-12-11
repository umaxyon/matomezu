package server

// バックアップ: 利用者は、画面でバックアップを並べ、今すぐ取り、選んだ物に戻せる。口は SetBackups で渡す（無ければ画面から扱えない）。
// 戻す物として画面から受けるのは、一覧の中の名前だけで、パスは受けない（ファイルは常駐が一覧から組む）

import (
	"net/http"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/backup"
	"github.com/umaxyon/matomezu/internal/storage"
)

// Backups は、バックアップの口。Dir は置き場、Take は今すぐの分を取り、Restore は置き場のファイル path に戻し始める（常駐を止めて立て直すので、終わりは待たない）
type Backups struct {
	Dir     func() string
	Take    func(now time.Time) (backup.Entry, error)
	Restore func(path string) error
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

// BackupList は、置き場と、そこにあるバックアップ（新しい順）
type BackupList struct {
	Dir     string        `json:"dir"`
	Entries []BackupEntry `json:"entries"`
}

func backupList(b *Backups) (BackupList, error) {
	dir := b.Dir()
	all, err := backup.List(dir)
	if err != nil {
		return BackupList{}, err
	}
	list := BackupList{Dir: dir, Entries: make([]BackupEntry, 0, len(all))}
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
		list, err := backupList(b)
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
		list, err := backupList(b)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, list)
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
		all, err := backup.List(dir)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		i := slices.IndexFunc(all, func(e backup.Entry) bool { return e.Name == body.Name })
		if i < 0 {
			writeJSON(w, map[string]any{"ok": false, "reason": "unknown"})
			return
		}
		if all[i].Form > storage.DataVersion() {
			writeJSON(w, map[string]any{"ok": false, "reason": "newer"})
			return
		}
		if err := b.Restore(all[i].Path(dir)); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"ok": true})
	}))
}
