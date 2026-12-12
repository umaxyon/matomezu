package storage

import (
	"path/filepath"
	"testing"
)

// ほかのホストとつなぐが入で利用者名が空（空白だけも）の利用者の設定は切にし、利用者名のある物と、切の物は変えない
func TestConnectHostsIsTurnedOffWithoutAUserName(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 47,
		`INSERT INTO settings VALUES
			('empty', '{"lang":"ja","@matomezu/network:connect-hosts":true}', 'x'),
			('blank', '{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"  "}', 'x'),
			('named', '{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"alice"}', 'x'),
			('off', '{"@matomezu/network:connect-hosts":false}', 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	want := map[string]string{
		"empty": `{"lang":"ja"}`,
		"blank": `{"@matomezu/base:user-name":"  "}`,
		"named": `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"alice"}`,
		"off":   `{"@matomezu/network:connect-hosts":false}`,
	}
	for user, w := range want {
		var got string
		if err := db.QueryRow(`SELECT body FROM settings WHERE user = ?`, user).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != w {
			t.Errorf("%s: got %s, want %s", user, got, w)
		}
	}
}
