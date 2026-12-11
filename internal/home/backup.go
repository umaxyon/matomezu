package home

// バックアップの設定と、データを入れ替えた印: どちらもデータ（data.db）の外に持つ。設定は、データをリストアしても今のままにし、
// matomezu restore が常駐もデータも開かずに置き場を知るため。印は、リストアのたびに変わり、窓が「つないだ常駐のデータが入れ替わった」と知るため

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

const (
	backupSettingsFile = "backup.json"
	restoredFile       = "restored.json"
)

// BackupKeepDefault は、毎日の分（今すぐ取った物も数える）を残す数の既定
const BackupKeepDefault = 7

// BackupDaily は、毎日の分を取るか（止めても、移し替える前・リストアする前・今すぐの分は取る）
type BackupDaily string

const (
	BackupDailyOn  BackupDaily = "on"
	BackupDailyOff BackupDaily = "off"
)

// BackupSettings は、バックアップの設定。Dir は置き場（空なら既定の backups）
type BackupSettings struct {
	Daily BackupDaily `json:"daily"`
	Keep  int         `json:"keep"`
	Dir   string      `json:"dir,omitempty"`
}

// DefaultBackupsDir は、既定のバックアップの置き場
func (h *Home) DefaultBackupsDir() string {
	return filepath.Join(h.Dir, "backups")
}

// ReadBackupSettings は、バックアップの設定（無いか形の合わない値は既定にする）
func (h *Home) ReadBackupSettings() (BackupSettings, error) {
	s := BackupSettings{Daily: BackupDailyOn, Keep: BackupKeepDefault}
	b, err := os.ReadFile(filepath.Join(h.Dir, backupSettingsFile))
	if errors.Is(err, fs.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	var got BackupSettings
	if err := json.Unmarshal(b, &got); err != nil {
		return s, fmt.Errorf("%s: %w", backupSettingsFile, err)
	}
	if got.Daily == BackupDailyOff {
		s.Daily = BackupDailyOff
	}
	if got.Keep >= 1 {
		s.Keep = got.Keep
	}
	s.Dir = got.Dir
	return s, nil
}

// WriteBackupSettings は、バックアップの設定を書く
func (h *Home) WriteBackupSettings(s BackupSettings) error {
	b, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(h.Dir, backupSettingsFile+".tmp")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(h.Dir, backupSettingsFile))
}

// BackupsDir は、バックアップの置き場（設定に無いか読めなければ既定）
func (h *Home) BackupsDir() string {
	s, err := h.ReadBackupSettings()
	if err != nil || s.Dir == "" {
		return h.DefaultBackupsDir()
	}
	return s.Dir
}

// Restored は、データを最後に入れ替えた印 Mark と、入れ替えたデータの時点 At（バックアップを取った時刻。分からなければゼロ）と、
// 立て直した常駐が参加中の AI にそれを知らせたか Told
type Restored struct {
	Mark   string    `json:"mark"`
	At     time.Time `json:"at"`
	Before string    `json:"before,omitempty"` // リストアの前のデータのバックアップのパス（前のデータが無かったなら空）
	Told   bool      `json:"told,omitempty"`
}

// ReadRestored は、データを最後に入れ替えた印（入れ替えたことが無ければ空）
func (h *Home) ReadRestored() (Restored, error) {
	var r Restored
	b, err := os.ReadFile(filepath.Join(h.Dir, restoredFile))
	if errors.Is(err, fs.ErrNotExist) {
		return r, nil
	}
	if err != nil {
		return r, err
	}
	if err := json.Unmarshal(b, &r); err != nil {
		return Restored{}, fmt.Errorf("%s: %w", restoredFile, err)
	}
	return r, nil
}

// MarkRestored は、データを時点 at のデータに入れ替えたあとに、新しい印を書く（立った常駐が、窓に読み込み直させ、AI に知らせる）。
// before は、リストアの前のデータのバックアップのパス（立った常駐が、リストアしたデータに無い参加者を見つけるのに読む）
func (h *Home) MarkRestored(at time.Time, before string) error {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return err
	}
	return h.writeRestored(Restored{Mark: hex.EncodeToString(b), At: at, Before: before})
}

// RestoredTold は、立て直した常駐が、入れ替えたことを参加中の AI に知らせたと覚える
func (h *Home) RestoredTold() error {
	r, err := h.ReadRestored()
	if err != nil || r.Mark == "" {
		return err
	}
	r.Told = true
	return h.writeRestored(r)
}

func (h *Home) writeRestored(r Restored) error {
	b, err := json.Marshal(r)
	if err != nil {
		return err
	}
	tmp := filepath.Join(h.Dir, restoredFile+".tmp")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(h.Dir, restoredFile))
}
