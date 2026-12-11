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
)

const (
	backupSettingsFile = "backup.json"
	restoredFile       = "restored"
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

// RestoredMark は、データを最後に入れ替えた印（入れ替えたことが無ければ空）
func (h *Home) RestoredMark() (string, error) {
	b, err := os.ReadFile(filepath.Join(h.Dir, restoredFile))
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	return string(b), err
}

// MarkRestored は、データを入れ替える前に、新しい印を書く（入れ替えに失敗しても、窓が余計に読み直すだけ）
func (h *Home) MarkRestored() error {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(h.Dir, restoredFile), []byte(hex.EncodeToString(b)), 0o600)
}
