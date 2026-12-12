package storage

import (
	"fmt"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
)

// Database は、接続文字列が指す置き場: SQLite のファイルか、PostgreSQL の database
type Database struct {
	SQLite   string // SQLite のファイルの絶対パス（PostgreSQL なら空）
	Postgres string // PostgreSQL の接続文字列（SQLite なら空）
}

// ParseDatabase は、接続文字列 s の置き場。空なら内部の SQLite（internal）。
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
		return Database{Postgres: s}, nil
	}
	return Database{}, fmt.Errorf("the database must start with sqlite:// or postgres://")
}

var windowsDrive = regexp.MustCompile(`^/[A-Za-z]:/`)

// MaskDatabase は、接続文字列 s のパスワードを伏せた物（ログ・誤り・画面に出すとき）
func MaskDatabase(s string) string {
	u, err := url.Parse(s)
	if err != nil {
		return "(a connection string that cannot be read)"
	}
	if u.User != nil {
		if _, has := u.User.Password(); has {
			u.User = url.UserPassword(u.User.Username(), "****")
		}
	}
	q := u.Query()
	if q.Has("password") {
		q.Set("password", "****")
		u.RawQuery = q.Encode()
	}
	return strings.Replace(u.String(), "%2A%2A%2A%2A", "****", -1)
}

// Shown は、画面に見せる接続文字列（SQLite は sqlite:// と絶対パス、PostgreSQL はパスワードを伏せた物）
func (d Database) Shown() string {
	if d.Postgres != "" {
		return MaskDatabase(d.Postgres)
	}
	p := filepath.ToSlash(d.SQLite)
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return "sqlite://" + p
}
