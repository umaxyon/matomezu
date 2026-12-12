package storage

import (
	"path/filepath"
	"testing"
)

// ビジターの参加者（state が visitor）と、ビジターとして頼んだ要求中の参加者（as が visitor）を消し、ほかの参加者は残す
func TestDropVisitorParticipants(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 52,
		`INSERT INTO kinds (n, subject, spec) VALUES (1, '@matomezu/base:participant', '[]')`,
		`CREATE TABLE rec_1 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_1 VALUES
			('p1', '{"id":"p1","state":"visitor"}', 1, 'x'),
			('p2', '{"id":"p2","state":"requested","as":"visitor"}', 1, 'x'),
			('p3', '{"id":"p3","state":"joined","workroom":"w"}', 1, 'x'),
			('p4', '{"id":"p4","state":"requested"}', 1, 'x')`,
		`INSERT INTO records VALUES
			('@matomezu/base:participant', 'p5', '{"id":"p5","state":"visitor"}', 1, 'x'),
			('@matomezu/base:participant', 'p6', '{"id":"p6","state":"joined"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	ids := func(q string) []string {
		rows, err := db.Query(q)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			out = append(out, id)
		}
		return out
	}
	if got := ids(`SELECT id FROM rec_1 ORDER BY id`); len(got) != 2 || got[0] != "p3" || got[1] != "p4" {
		t.Errorf("rec_1: got %v", got)
	}
	if got := ids(`SELECT id FROM records WHERE subject = '@matomezu/base:participant' ORDER BY id`); len(got) != 1 || got[0] != "p6" {
		t.Errorf("records: got %v", got)
	}
}
