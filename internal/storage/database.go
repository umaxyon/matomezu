package storage

import (
	"encoding/json"
	"fmt"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Database は、接続文字列が指すデータベース: SQLite のファイルか、PostgreSQL の database。
// PostgreSQL の接続文字列（パスワードを含みうる）は外に出さず、つなぐ口（OpenPostgres など）だけが読む。String と JSON は伏せた物（Shown）
type Database struct {
	SQLite   string // SQLite のファイルの絶対パス（PostgreSQL なら空）
	postgres string // PostgreSQL の接続文字列（SQLite なら空）
}

// IsPostgres は、PostgreSQL のデータベースか
func (d Database) IsPostgres() bool { return d.postgres != "" }

func (d Database) String() string { return d.Shown() }

func (d Database) GoString() string { return "storage.Database(" + d.Shown() + ")" }

func (d Database) MarshalJSON() ([]byte, error) { return json.Marshal(d.Shown()) }

// OpenPostgres は、PostgreSQL のデータベースを開く（OpenPostgres を見よ）
func (d Database) OpenPostgres(o PostgresOptions) (Storage, error) {
	return OpenPostgres(d.postgres, o)
}

// InitPostgres は、PostgreSQL の database に matomezu の表を作る（InitPostgres を見よ）
func (d Database) InitPostgres() error { return InitPostgres(d.postgres) }

// RestorePostgres は、PostgreSQL のデータベースの中身をデータのファイル src に置き換える（RestorePostgres を見よ）
func (d Database) RestorePostgres(o PostgresOptions, dir, src string, now time.Time) (string, error) {
	return RestorePostgres(d.postgres, o, dir, src, now)
}

// ParseDatabase は、接続文字列 s のデータベース。空なら内部の SQLite（internal）。
// sqlite:// は絶対パスだけ（sqlite:///home/me/data.db、Windows は sqlite:///C:/Users/me/data.db）。postgres:// と postgresql:// は PostgreSQL
func ParseDatabase(s, internal string) (Database, error) {
	switch {
	case s == "":
		return Database{SQLite: internal}, nil
	case strings.HasPrefix(s, "sqlite://"):
		p := strings.TrimPrefix(s, "sqlite://")
		if windowsDrive.MatchString(p) {
			p = p[1:]
		}
		p = filepath.FromSlash(p)
		if !filepath.IsAbs(p) {
			return Database{}, fmt.Errorf("the path of a sqlite:// database must be absolute (such as sqlite:///home/me/data.db)")
		}
		return Database{SQLite: filepath.Clean(p)}, nil
	case strings.HasPrefix(s, "postgres://"), strings.HasPrefix(s, "postgresql://"):
		if _, err := url.Parse(s); err != nil {
			return Database{}, fmt.Errorf("the postgres:// database cannot be read: %s", MaskDatabase(s))
		}
		return Database{postgres: s}, nil
	}
	return Database{}, fmt.Errorf("the database must start with sqlite:// or postgres://")
}

var windowsDrive = regexp.MustCompile(`^/[A-Za-z]:/`)

// MaskDatabase は、接続文字列 s のパスワード（利用者情報・password・クライアントの鍵の sslpassword）を伏せた物（ログ・誤り・画面に出すとき）。
// pgx は # を値の一部として、/ より前の @ までの ? を利用者情報として読むので、url.Parse がそこで分けないように書き換えてから読む
func MaskDatabase(s string) string {
	s = strings.ReplaceAll(s, "#", "%23")
	if scheme, rest, ok := strings.Cut(s, "://"); ok {
		if i := strings.IndexAny(rest, "@/"); i >= 0 && rest[i] == '@' {
			s = scheme + "://" + strings.ReplaceAll(rest[:i], "?", "%3F") + rest[i:]
		}
	}
	u, err := url.Parse(s)
	if err != nil {
		return "(a connection string that cannot be read)"
	}
	if u.User != nil {
		if _, has := u.User.Password(); has {
			u.User = url.UserPassword(u.User.Username(), "****")
		}
	}
	u.RawQuery = maskQuery(u.RawQuery)
	return strings.Replace(u.String(), "%2A%2A%2A%2A", "****", -1)
}

// maskQuery は、クエリ q のパスワードの値を伏せた物。url.ParseQuery は ; や壊れた % のある組を捨てるが、pgx は読むので、& で分けて見る
func maskQuery(q string) string {
	pairs := strings.Split(q, "&")
	for i, pair := range pairs {
		key, _, _ := strings.Cut(pair, "=")
		name, err := url.PathUnescape(strings.TrimSpace(key))
		if err == nil && (name == "password" || name == "sslpassword") {
			pairs[i] = key + "=****"
		}
	}
	return strings.Join(pairs, "&")
}

// Shown は、画面に見せる接続文字列（SQLite は sqlite:// と絶対パス、PostgreSQL はパスワードを伏せた物）
func (d Database) Shown() string {
	if d.postgres != "" {
		return MaskDatabase(d.postgres)
	}
	p := filepath.ToSlash(d.SQLite)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return "sqlite://" + p
}
