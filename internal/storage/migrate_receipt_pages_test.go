package storage

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

// アンサー控えは（種類の表に在っても伝えられる前の records に在っても）binder を外してバインダのページの写し（並びの順。本文のまま）を持ち、バインダが無ければ空の写しを持つ。
// 答え中のシートの無いバインダは、ページ・entries の行・アノテーション・シートごと消え、入っていたフォルダの並びからも外れ、その控えのクエスチョン郵便は行き先を外す。
// 答え中のシートの在るバインダは残り、その郵便も行き先のまま。ほかの種類の郵便は変えない
func TestReceiptsHoldQuestionPages(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 66,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/base:answer-sheet', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('s1', '{"id":"s1","book":"b1","binder":"q","workroom":"w1","state":"cancelled","answers":{}}', 1, 'x'),
			('s2', '{"id":"s2","book":"b1","binder":"q2","workroom":"w1","state":"answering","answers":{}}', 1, 'x')`,
		`INSERT INTO kinds (n, subject, spec) VALUES (3, '@matomezu/base:answer-receipt', '[{"name":"binder","type":"text"}]')`,
		`CREATE TABLE rec_3 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL, k0 TEXT)`,
		`INSERT INTO rec_3 VALUES
			('r4', '{"id":"r4","book":"b1","binder":"q","title":"配置の相談","workroom":"w1","answers":{"p1":{"text":"<右>"}},"sent":[],"openedAt":"a","submittedAt":"b"}', 2, 'x', 'q')`,
		`INSERT INTO record_annotations VALUES ('@matomezu/base:answer-sheet', 's1', '[{"id":"n1"}]', 'x')`,
		`INSERT INTO records (subject, id, body, version, updated_at) VALUES
			('@matomezu/base:answer-receipt', 'r1', '{"id":"r1","book":"b1","binder":"q","title":"配置の相談","workroom":"w1","answers":{},"sent":[],"openedAt":"a","submittedAt":"b"}', 1, 'x'),
			('@matomezu/base:answer-receipt', 'r2', '{"id":"r2","book":"b1","binder":"q2","title":"名前の相談","workroom":"w1","answers":{},"sent":[],"openedAt":"a","submittedAt":"b"}', 1, 'x'),
			('@matomezu/base:answer-receipt', 'r3', '{"id":"r3","book":"b1","binder":"gone","title":"古い相談","workroom":"w1","answers":{},"sent":[],"openedAt":"a","submittedAt":"b"}', 1, 'x'),
			('@matomezu/base:mail', 'm1', '{"id":"m1","mail":"@matomezu/base:question-mail","to":{"book":"b1","page":"p2"},"props":{"sheet":"r1","title":"配置の相談"}}', 1, 'x'),
			('@matomezu/base:mail', 'm2', '{"id":"m2","mail":"@matomezu/base:question-mail","to":{"book":"b1","page":"p3"},"props":{"sheet":"r2","title":"名前の相談"}}', 1, 'x'),
			('@matomezu/base:mail', 'm3', '{"id":"m3","mail":"@matomezu/base:letter","to":{"book":"b1","page":"p2"},"props":{"sheet":"r1"}}', 1, 'x')`,
		`INSERT INTO folders VALUES
			('b1', '{"id":"b1","title":"ブック","lineup":[{"kind":"page","id":"p0"},{"kind":"folder","id":"q"},{"kind":"folder","id":"q2"}]}', 3, 'x'),
			('q', '{"folderRole":"binder","id":"q","title":"配置の相談","lineup":[{"kind":"page","id":"p2"},{"kind":"page","id":"p1"}]}', 1, 'x'),
			('q2', '{"folderRole":"binder","id":"q2","title":"名前の相談","pageType":"@matomezu/question:question","lineup":[{"kind":"page","id":"p3"}]}', 1, 'x')`,
		`INSERT INTO pages VALUES
			('p0', '{"kind":"page","id":"p0","title":"表紙"}', 1, 'x'),
			('p1', '{"kind":"page","id":"p1","title":"配置 <A&B>"}', 1, 'x'),
			('p2', '{"kind":"page","id":"p2","title":"名前"}', 1, 'x'),
			('p3', '{"kind":"page","id":"p3","title":"呼び名"}', 1, 'x')`,
		`INSERT INTO entries VALUES ('p0', 'b1'), ('q', 'b1'), ('q2', 'b1'), ('p1', 'q'), ('p2', 'q'), ('p3', 'q2')`,
		`INSERT INTO page_annotations VALUES ('p1', '[{"id":"a1"}]', 'x'), ('p3', '[{"id":"a3"}]', 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	receipt := func(id, want string) {
		t.Helper()
		var body string
		if err := db.QueryRow(`SELECT body FROM records WHERE subject = '@matomezu/base:answer-receipt' AND id = ?`, id).Scan(&body); err != nil {
			t.Fatal(err)
		}
		var g, w any
		_ = json.Unmarshal([]byte(body), &g)
		_ = json.Unmarshal([]byte(want), &w)
		gb, _ := json.Marshal(g)
		wb, _ := json.Marshal(w)
		if string(gb) != string(wb) {
			t.Errorf("receipt %s: got %s\nwant %s", id, gb, wb)
		}
	}
	receipt("r1", `{"id":"r1","book":"b1","title":"配置の相談","workroom":"w1","answers":{},"sent":[],
		"pages":[{"kind":"page","id":"p2","title":"名前"},{"kind":"page","id":"p1","title":"配置 <A&B>"}],"openedAt":"a","submittedAt":"b"}`)
	receipt("r2", `{"id":"r2","book":"b1","title":"名前の相談","workroom":"w1","answers":{},"sent":[],
		"pages":[{"kind":"page","id":"p3","title":"呼び名"}],"openedAt":"a","submittedAt":"b"}`)
	receipt("r3", `{"id":"r3","book":"b1","title":"古い相談","workroom":"w1","answers":{},"sent":[],"pages":[],"openedAt":"a","submittedAt":"b"}`)

	var r4 string
	if err := db.QueryRow(`SELECT body FROM rec_3 WHERE id = 'r4'`).Scan(&r4); err != nil {
		t.Fatal(err)
	}
	if want := `{"id":"r4","book":"b1","title":"配置の相談","workroom":"w1","answers":{"p1":{"text":"<右>"}},"sent":[],"openedAt":"a","submittedAt":"b",` +
		`"pages":[{"kind":"page","id":"p2","title":"名前"},{"kind":"page","id":"p1","title":"配置 <A&B>"}]}`; r4 != want {
		t.Errorf("receipt r4: got %s\nwant %s", r4, want)
	}

	count := func(q string, want int, args ...any) {
		t.Helper()
		var n int
		if err := db.QueryRow(q, args...).Scan(&n); err != nil || n != want {
			t.Errorf("%s %v: %d (%v), want %d", q, args, n, err, want)
		}
	}
	count(`SELECT COUNT(*) FROM folders WHERE id = 'q'`, 0)
	count(`SELECT COUNT(*) FROM pages WHERE id IN ('p1', 'p2')`, 0)
	count(`SELECT COUNT(*) FROM entries WHERE id IN ('q', 'p1', 'p2') OR folder = 'q'`, 0)
	count(`SELECT COUNT(*) FROM page_annotations WHERE page = 'p1'`, 0)
	count(`SELECT COUNT(*) FROM rec_2 WHERE id = 's1'`, 0)
	count(`SELECT COUNT(*) FROM record_annotations WHERE id = 's1'`, 0)

	count(`SELECT COUNT(*) FROM folders WHERE id = 'q2'`, 1)
	count(`SELECT COUNT(*) FROM pages WHERE id IN ('p0', 'p3')`, 2)
	count(`SELECT COUNT(*) FROM entries WHERE id IN ('p0', 'q2', 'p3')`, 3)
	count(`SELECT COUNT(*) FROM page_annotations WHERE page = 'p3'`, 1)
	count(`SELECT COUNT(*) FROM rec_2 WHERE id = 's2'`, 1)

	mail := func(id, want string) {
		t.Helper()
		var body string
		if err := db.QueryRow(`SELECT body FROM records WHERE subject = '@matomezu/base:mail' AND id = ?`, id).Scan(&body); err != nil {
			t.Fatal(err)
		}
		if body != want {
			t.Errorf("mail %s: got %s\nwant %s", id, body, want)
		}
	}
	mail("m1", `{"id":"m1","mail":"@matomezu/base:question-mail","props":{"sheet":"r1","title":"配置の相談"}}`)
	mail("m2", `{"id":"m2","mail":"@matomezu/base:question-mail","to":{"book":"b1","page":"p3"},"props":{"sheet":"r2","title":"名前の相談"}}`)
	mail("m3", `{"id":"m3","mail":"@matomezu/base:letter","to":{"book":"b1","page":"p2"},"props":{"sheet":"r1"}}`)

	var body string
	var version int
	if err := db.QueryRow(`SELECT body, version FROM folders WHERE id = 'b1'`).Scan(&body, &version); err != nil {
		t.Fatal(err)
	}
	if want := `{"id":"b1","title":"ブック","lineup":[{"kind":"page","id":"p0"},{"kind":"folder","id":"q2"}]}`; body != want || version != 4 {
		t.Errorf("the parent: %s (version %d), want %s (version 4)", body, version, want)
	}
}
