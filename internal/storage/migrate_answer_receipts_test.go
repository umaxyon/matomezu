package storage

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

// サブミットしたシートだけが同じ id のアンサー控えになる: 名前はバインダの今の名前、送った答えはページの順に、クエスチョンのタイプは選択肢の文を添え、
// バインダに無いページの答えは後ろに名前を空にして。ほかの状態のシートは変えない。
// 控えは、あとの移し替え（migrate_receipt_pages.go）で binder を外しページの写しを持つ
func TestSubmittedSheetsBecomeReceipts(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 63,
		`INSERT INTO kinds (n, subject, spec) VALUES (2, '@matomezu/base:answer-sheet', '[]')`,
		`CREATE TABLE rec_2 (id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO rec_2 VALUES
			('s1', '{"id":"s1","book":"b1","binder":"q","workroom":"w1","state":"submitted","answers":{"p2":{"text":"なし"},"p1":{"chosen":["o2"],"text":"右"},"p9":{"text":"古い"}},"openedAt":"2026-12-01T00:00:00.000Z","settledAt":"2026-12-01T01:00:00.000Z"}', 1, 'x'),
			('s2', '{"id":"s2","book":"b1","binder":"q9","workroom":"w1","state":"cancelled","answers":{},"openedAt":"2026-12-02T00:00:00.000Z"}', 1, 'x')`,
		`INSERT INTO folders VALUES
			('q', '{"folderRole":"binder","id":"q","title":"配置の相談","pageType":"@matomezu/question:question","lineup":[{"kind":"page","id":"p1"},{"kind":"page","id":"p2"}]}', 1, 'x'),
			('q9', '{"folderRole":"binder","id":"q9","title":"名前の相談","pageType":"@matomezu/question:question","lineup":[]}', 1, 'x')`,
		`INSERT INTO pages VALUES
			('p1', '{"kind":"page","id":"p1","title":"配置","choices":{"pick":"one","options":[{"id":"o1","label":"左"},{"id":"o2","label":"右"}]}}', 1, 'x'),
			('p2', '{"kind":"page","id":"p2","title":"名前"}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM rec_2 WHERE id = 's1'`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("the submitted sheet is still there (%d, %v)", n, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM rec_2 WHERE id = 's2'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("the cancelled sheet is gone (%d, %v)", n, err)
	}
	var body string
	if err := db.QueryRow(`SELECT body FROM records WHERE subject = '@matomezu/base:answer-receipt' AND id = 's1'`).Scan(&body); err != nil {
		t.Fatal(err)
	}
	var got, want any
	_ = json.Unmarshal([]byte(body), &got)
	_ = json.Unmarshal([]byte(`{
		"id":"s1","book":"b1","title":"配置の相談","workroom":"w1",
		"answers":{"p1":{"chosen":["o2"],"text":"右"},"p2":{"text":"なし"},"p9":{"text":"古い"}},
		"sent":[
			{"page":"p1","title":"配置","answer":{"chosen":[{"id":"o2","label":"右"}],"text":"右"}},
			{"page":"p2","title":"名前","answer":{"text":"なし"}},
			{"page":"p9","title":"","answer":{"text":"古い"}}
		],
		"pages":[
			{"kind":"page","id":"p1","title":"配置","choices":{"pick":"one","options":[{"id":"o1","label":"左"},{"id":"o2","label":"右"}]}},
			{"kind":"page","id":"p2","title":"名前"}
		],
		"openedAt":"2026-12-01T00:00:00.000Z","submittedAt":"2026-12-01T01:00:00.000Z"}`), &want)
	g, _ := json.Marshal(got)
	w, _ := json.Marshal(want)
	if string(g) != string(w) {
		t.Errorf("got %s\nwant %s", g, w)
	}
}
