package storage

import (
	"encoding/json"
	"path/filepath"
	"reflect"
	"testing"
)

const chartTable = `{"columns":[{"id":"m","name":"月","type":"text"}],"rows":[{"id":"r1","cells":["1月"]}]}`

// chartPage は、表を持つチャート（キャプション caption）を、並び・箱の子・slide に置いたページ（表を持たないチャートも 1 つ）
func chartPage(id string) string {
	chart := func(cid, caption string) string {
		return `{"id":"` + cid + `","item":"` + chartItem + `","x":0,"y":0,"props":{"caption":"` + caption + `","view":"bar"},"table":` + chartTable + `}`
	}
	return `{"kind":"page","id":"` + id + `","type":"@matomezu/slide:slide","title":"p","items":[` + chart("c1", "売上") +
		`,{"id":"b1","item":"@matomezu/box:shape-box","x":0,"y":0,"props":{},"shapes":[` + chart("c2", "") + `]}` +
		`,{"id":"c4","item":"` + chartItem + `","x":0,"y":0,"props":{}}],"slide":[` + chart("c3", "売上") + `]}`
}

func chartsTestDB(t *testing.T, home string, extra ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "data.db")
	stmts := append([]string{
		`INSERT INTO settings (user, body, updated_at) VALUES ('me', '{"@matomezu/base:lang":"matomezu:ja"}', 'x')`,
		`INSERT OR REPLACE INTO folders (id, body, version, updated_at) VALUES ('` + HomeID + `', '{"folderRole":"home","id":"` + HomeID + `","lineup":` + home + `}', 1, 'x'),
			('docs', '{"folderRole":"folder","id":"docs","systemFolder":"@matomezu/base:documents","lineup":[]}', 1, 'x'),
			('imgs', '{"folderRole":"folder","id":"imgs","systemFolder":"@matomezu/image:images","lineup":[]}', 1, 'x')`,
		`INSERT INTO pages (id, body, version, updated_at) VALUES ('p1', '` + chartPage("p1") + `', 1, 'x')`,
		`INSERT INTO entries (id, folder) VALUES ('docs', '` + HomeID + `'), ('imgs', '` + HomeID + `'), ('p1', '` + HomeID + `')`,
	}, extra...)
	beforeMigration(t, path, 72, stmts...)
	return path
}

// データセットのフォルダが無ければ、書庫ホームの先頭のシステムフォルダの印の順の所に作り、チャートごとに 1 枚のデータセットを足す。
// 名前はキャプション（空ならデータセット）で、重なれば番号を付ける。チャートは表を外して props.dataset で指す（並び・箱の子・slide のどれも）
func TestChartsMoveToDatasets(t *testing.T) {
	sqliteOnly(t)
	path := chartsTestDB(t, `[{"kind":"folder","id":"docs"},{"kind":"folder","id":"imgs"},{"kind":"page","id":"p1"}]`)
	db := open(t, path).(*sqlStorage).db.DB
	var homeBody string
	if err := db.QueryRow(`SELECT body FROM folders WHERE id = ?`, HomeID).Scan(&homeBody); err != nil {
		t.Fatal(err)
	}
	home, _ := lineupOf(json.RawMessage(homeBody))
	var refs []lineupRef
	for _, r := range home {
		var e lineupRef
		_ = json.Unmarshal(r, &e)
		refs = append(refs, e)
	}
	if len(refs) != 4 || refs[0].ID != "docs" || refs[2].ID != "imgs" {
		t.Fatalf("home: %v", refs)
	}
	folder := refs[1].ID
	var folderBody string
	if err := db.QueryRow(`SELECT body FROM folders WHERE id = ?`, folder).Scan(&folderBody); err != nil {
		t.Fatal(err)
	}
	if systemFolderMark(json.RawMessage(folderBody)) != datasetsMark {
		t.Fatalf("folder: %s", folderBody)
	}
	lineup, _ := lineupOf(json.RawMessage(folderBody))
	var titles []string
	var datasets []string
	for _, r := range lineup {
		var e lineupRef
		_ = json.Unmarshal(r, &e)
		var body string
		if err := db.QueryRow(`SELECT body FROM pages WHERE id = ?`, e.ID).Scan(&body); err != nil {
			t.Fatal(err)
		}
		var p struct {
			Type, Title string
			Table       json.RawMessage
		}
		_ = json.Unmarshal([]byte(body), &p)
		if p.Type != datasetType || string(p.Table) != chartTable {
			t.Errorf("dataset: %s", body)
		}
		var holder string
		if err := db.QueryRow(`SELECT folder FROM entries WHERE id = ?`, e.ID).Scan(&holder); err != nil || holder != folder {
			t.Errorf("entry of %s: %s %v", e.ID, holder, err)
		}
		titles = append(titles, p.Title)
		datasets = append(datasets, e.ID)
	}
	if want := []string{"売上", "データセット", "売上 2"}; !reflect.DeepEqual(titles, want) {
		t.Errorf("titles: %v, want %v", titles, want)
	}
	var page string
	var version int
	if err := db.QueryRow(`SELECT body, version FROM pages WHERE id = 'p1'`).Scan(&page, &version); err != nil {
		t.Fatal(err)
	}
	var p struct {
		Items []struct {
			Props  map[string]any
			Table  json.RawMessage
			Shapes []struct {
				Props map[string]any
				Table json.RawMessage
			}
		}
		Slide []struct {
			Props map[string]any
			Table json.RawMessage
		}
	}
	if err := json.Unmarshal([]byte(page), &p); err != nil {
		t.Fatal(err)
	}
	got := []any{p.Items[0].Props["dataset"], p.Items[1].Shapes[0].Props["dataset"], p.Slide[0].Props["dataset"], p.Items[2].Props["dataset"]}
	if want := []any{datasets[0], datasets[1], datasets[2], nil}; !reflect.DeepEqual(got, want) {
		t.Errorf("dataset props: %v, want %v", got, want)
	}
	if p.Items[0].Table != nil || p.Items[1].Shapes[0].Table != nil || p.Slide[0].Table != nil {
		t.Errorf("table left: %s", page)
	}
	if p.Items[0].Props["caption"] != "売上" || version != 2 {
		t.Errorf("props or version: %s %d", page, version)
	}
}

// データセットのフォルダが在れば、その末尾に足し、中の名前と重ならない名前にする
func TestChartsMoveIntoExistingDatasets(t *testing.T) {
	sqliteOnly(t)
	path := chartsTestDB(t, `[{"kind":"folder","id":"docs"},{"kind":"folder","id":"ds"},{"kind":"folder","id":"imgs"},{"kind":"page","id":"p1"}]`,
		`INSERT INTO folders (id, body, version, updated_at) VALUES ('ds', '{"folderRole":"folder","id":"ds","systemFolder":"`+datasetsMark+`","lineup":[{"kind":"page","id":"d0"}]}', 1, 'x')`,
		`INSERT INTO pages (id, body, version, updated_at) VALUES ('d0', '{"kind":"page","id":"d0","type":"`+datasetType+`","title":"売上"}', 1, 'x')`,
		`INSERT INTO entries (id, folder) VALUES ('ds', '`+HomeID+`'), ('d0', 'ds')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	var body string
	var version int
	if err := db.QueryRow(`SELECT body, version FROM folders WHERE id = 'ds'`).Scan(&body, &version); err != nil {
		t.Fatal(err)
	}
	lineup, _ := lineupOf(json.RawMessage(body))
	var titles []string
	for _, r := range lineup {
		var e lineupRef
		_ = json.Unmarshal(r, &e)
		var p string
		if err := db.QueryRow(`SELECT json_extract(body, '$.title') FROM pages WHERE id = ?`, e.ID).Scan(&p); err != nil {
			t.Fatal(err)
		}
		titles = append(titles, p)
	}
	if want := []string{"売上", "売上 2", "データセット", "売上 3"}; !reflect.DeepEqual(titles, want) || version != 2 {
		t.Errorf("titles: %v (version %d), want %v", titles, version, want)
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM folders WHERE json_extract(body, '$.systemFolder') = ?`, datasetsMark).Scan(&n); err != nil || n != 1 {
		t.Errorf("datasets folders: %d %v", n, err)
	}
}
