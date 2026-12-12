package storage

import (
	"path/filepath"
	"testing"
)

// チケットを指すカレントワークで afterSwitch の無い物に "start" を足す。none の物・もう値のある物は変えない
func TestCurrentWorkAfterSwitchIsAdded(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 53,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/taskboard:current-work', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('w1', '{"id":"w1","ticket":"t1"}', 1, 'x'),
			('w2', '{"id":"w2","ticket":"none"}', 1, 'x'),
			('w3', '{"id":"w3","ticket":"t3","afterSwitch":"wait"}', 1, 'x')`,
		`INSERT INTO records VALUES
			('@matomezu/taskboard:current-work', 'w4', '{"id":"w4","ticket":"t4"}', 1, 'x')`,
		// カレントワークのワークルーム（無いと、71 の移し替えがそのカレントワークを消す）
		`INSERT INTO records VALUES
			('@matomezu/base:workroom', 'w1', '{"id":"w1"}', 1, 'x'), ('@matomezu/base:workroom', 'w2', '{"id":"w2"}', 1, 'x'),
			('@matomezu/base:workroom', 'w3', '{"id":"w3"}', 1, 'x'), ('@matomezu/base:workroom', 'w4', '{"id":"w4"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	body := func(q string) string {
		var b string
		if err := db.QueryRow(q).Scan(&b); err != nil {
			t.Fatal(err)
		}
		return b
	}
	want := map[string]string{
		`SELECT body FROM rec_2 WHERE id = 'w1'`:   `{"afterSwitch":"start","id":"w1","ticket":"t1"}`,
		`SELECT body FROM rec_2 WHERE id = 'w2'`:   `{"id":"w2","ticket":"none"}`,
		`SELECT body FROM rec_2 WHERE id = 'w3'`:   `{"id":"w3","ticket":"t3","afterSwitch":"wait"}`,
		`SELECT body FROM records WHERE id = 'w4'`: `{"afterSwitch":"start","id":"w4","ticket":"t4"}`,
	}
	for q, w := range want {
		if got := body(q); got != w {
			t.Errorf("%s: got %s, want %s", q, got, w)
		}
	}
}
