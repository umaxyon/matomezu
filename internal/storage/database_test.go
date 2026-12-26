package storage

import (
	"encoding/json"
	"fmt"
	"runtime"
	"strings"
	"testing"
)

// 接続文字列: 空は内部の SQLite、sqlite:// は絶対パスだけ、postgres:// と postgresql:// は PostgreSQL、ほかは誤り
func TestParseDatabase(t *testing.T) {
	abs := "/home/me/data.db"
	if runtime.GOOS == "windows" {
		abs = `C:\Users\me\data.db`
	}
	sqliteURL := "sqlite://" + abs
	if runtime.GOOS == "windows" {
		sqliteURL = "sqlite:///C:/Users/me/data.db"
	}
	for _, c := range []struct {
		in   string
		want Database
		bad  bool
	}{
		{in: "", want: Database{SQLite: "/vault/data.db"}},
		{in: sqliteURL, want: Database{SQLite: abs}},
		{in: "sqlite://data.db", bad: true},
		{in: "postgres://u:p@db:5432/m", want: Database{postgres: "postgres://u:p@db:5432/m"}},
		{in: "postgresql://db/m", want: Database{postgres: "postgresql://db/m"}},
		{in: "mysql://db/m", bad: true},
	} {
		got, err := ParseDatabase(c.in, "/vault/data.db")
		if (err != nil) != c.bad || (!c.bad && got != c.want) {
			t.Errorf("%q: %+v, %v", c.in, got, err)
		}
	}
}

// 伏せた接続文字列にパスワードは出ない（利用者の名前やホストは出る）
func TestMaskDatabase(t *testing.T) {
	for in, want := range map[string]string{
		"postgres://u:secret@db:5432/m":                               "postgres://u:****@db:5432/m",
		"postgres://u@db/m?password=secret&x=1":                       "postgres://u@db/m?password=****&x=1",
		"postgres://u@db/m":                                           "postgres://u@db/m",
		"postgres://u@db/m?sslkey=/k&sslpassword=secret&x=1":          "postgres://u@db/m?sslkey=/k&sslpassword=****&x=1",
		"postgres://u:secret@db/m?password=secret&sslpassword=secret": "postgres://u:****@db/m?password=****&sslpassword=****",
		"postgres://u@db/m?password=a&password=secret":                "postgres://u@db/m?password=****&password=****",
		"postgres://u@db/m?sslpass%77ord=secret":                      "postgres://u@db/m?sslpass%77ord=****",
		"postgres://u@db/m?password=a;secret":                         "postgres://u@db/m?password=****",
		"postgres://u@db/m?password=a%zzsecret":                       "postgres://u@db/m?password=****",
		"postgres://u:12?secret@db/m":                                 "postgres://u:****@db/m",
		"postgres://u@db/m?application_name=a@b":                      "postgres://u@db/m?application_name=a@b",
		"postgres://db/m?application_name=a@b&password=secret":        "postgres://db/m?application_name=a@b&password=****",
		"postgres://u@db/m?sslpassword=a#secret":                      "postgres://u@db/m?sslpassword=****",
	} {
		if got := MaskDatabase(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}

// 画面に見せる接続文字列: SQLite は sqlite:// と絶対パス（内部の SQLite も同じ形）、PostgreSQL はパスワードを伏せる
func TestDatabaseShown(t *testing.T) {
	if got := (Database{postgres: "postgres://u:secret@db/m"}).Shown(); got != "postgres://u:****@db/m" {
		t.Errorf("postgres: %q", got)
	}
	if runtime.GOOS == "windows" {
		if got := (Database{SQLite: `C:\Users\me\data.db`}).Shown(); got != "sqlite:///C:/Users/me/data.db" {
			t.Errorf("sqlite: %q", got)
		}
		return
	}
	if got := (Database{SQLite: "/home/me/.matomezu/data.db"}).Shown(); got != "sqlite:///home/me/.matomezu/data.db" {
		t.Errorf("sqlite: %q", got)
	}
}

// データベースを文字にしても JSON にしても、パスワードは出ない
func TestDatabaseHidesThePassword(t *testing.T) {
	d, err := ParseDatabase("postgres://u:secret@db/m", "")
	if err != nil {
		t.Fatal(err)
	}
	j, _ := json.Marshal(struct{ DB Database }{d})
	for _, got := range []string{fmt.Sprint(d), fmt.Sprintf("%v %+v %#v %s", d, d, d, d), string(j), fmt.Errorf("x: %v", d).Error()} {
		if strings.Contains(got, "secret") {
			t.Errorf("shown: %s", got)
		}
	}
}

// search_path の値の最初の名前（"" で囲んだ物は外し、"" は " に）
func TestFirstOfSearchPath(t *testing.T) {
	for _, c := range []struct{ path, want string }{
		{`"$user", public`, "$user"},
		{`mine`, "mine"},
		{` mine , public`, "mine"},
		{`"My Schema", public`, "My Schema"},
		{`"a""b",public`, `a"b`},
		{``, ""},
	} {
		if got := firstOfSearchPath(c.path); got != c.want {
			t.Errorf("firstOfSearchPath(%q) = %q, want %q", c.path, got, c.want)
		}
	}
}
