package home

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/umaxyon/matomezu/internal/privatefile"
)

// databaseFile は、常駐が使う データベースの接続文字列を書くファイル（利用者が書く。無ければ内部の SQLite）
const databaseFile = "database.json"

// DatabaseSettings は、常駐が使う データベース。URL は接続文字列（sqlite:// か postgres://。空なら内部の SQLite）
type DatabaseSettings struct {
	URL string `json:"url,omitempty"`
}

// DatabaseSettingsPath は、データベースの接続文字列を書くファイルのパス
func (h *Home) DatabaseSettingsPath() string { return filepath.Join(h.Dir, databaseFile) }

// ReadDatabaseSettings は、常駐が使う データベース（ファイルが無ければ空）。
// 手で書いたファイルにはパスワードが入りうるので、読む前に本人だけの物に直す（直せなくても読む）
func (h *Home) ReadDatabaseSettings() (DatabaseSettings, error) {
	var s DatabaseSettings
	_ = privatefile.RestrictMine(h.DatabaseSettingsPath())
	b, err := os.ReadFile(h.DatabaseSettingsPath())
	if errors.Is(err, fs.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	if err := json.Unmarshal(b, &s); err != nil {
		return s, fmt.Errorf("%s: %w", databaseFile, err)
	}
	return s, nil
}

// SearchIndexPath は、PostgreSQL を使うときの、探す文字の索引を置く手元の SQLite のファイル
func (h *Home) SearchIndexPath() string { return filepath.Join(h.Dir, "search.db") }
