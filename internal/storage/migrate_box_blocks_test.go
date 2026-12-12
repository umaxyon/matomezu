package storage

import (
	"encoding/json"
	"path/filepath"
	"regexp"
	"testing"
)

// キャプションの空でない行を太字でくくり、印の字の前にはいつも \ を置く（空の行はくくらない）
func TestBoldLinesEscapeTheMarks(t *testing.T) {
	for in, want := range map[string]string{
		"見出し":             `**見出し**`,
		`*a{warn:b}c\d**`: `**\*a\{warn:b\}c\\d\*\***`,
		"一\n\n二":          "**一**\n\n**二**",
		"😀":               `**😀**`,
	} {
		if got := boldLines(in); got != want {
			t.Errorf("boldLines(%q) = %q, want %q", in, got, want)
		}
	}
}

// 箱（どの深さの子も）のキャプションと本文をブロックに移し（区切り線の有無に関わらず）、やめた項目を外す。キャプションの寄せが無ければ中央。
// 空白だけの物はブロックにしない。ブロックを持つ箱・箱でない物の caption は変えない。
// 本文だけで子も縦の位置も無い箱は縦の位置を上にする。ブロックの id はページで重ならない。変えた行だけ版を 1 上げる
func TestBoxesBecomeBlocks(t *testing.T) {
	sqliteOnly(t)
	path := filepath.Join(t.TempDir(), "data.db")
	beforeMigration(t, path, 50,
		`INSERT INTO pages VALUES
			('p1', '{"id":"p1","items":[`+
			`{"id":"a","x":1,"y":2,"item":"@matomezu/box:shape-nest-box","w":200,"h":100,"props":{"caption":"見出し","rule":true,"body":"本文","captionAlign":"left","bodyAlign":"right","bodyWidth":120,"color":"primary"},"shapes":[`+
			`{"id":"c","x":8,"y":60,"item":"@matomezu/box:shape-box","props":{"caption":"子","body":""}}]},`+
			`{"id":"d","x":300,"y":2,"item":"@matomezu/box:shape-box","props":{"caption":"","body":"だけ"}},`+
			`{"id":"e","x":400,"y":2,"item":"@matomezu/box:shape-box","props":{"caption":" ","body":"","vAlign":"bottom"}},`+
			`{"id":"f","x":500,"y":2,"item":"@matomezu/box:shape-box","props":{"caption":"","rule":false,"body":""}},`+
			`{"id":"g","x":600,"y":2,"item":"@matomezu/box:shape-box","props":{"caption":"両","rule":false,"body":"方"}},`+
			`{"id":"h","x":700,"y":2,"item":"@matomezu/box:shape-box","props":{},"blocks":[{"id":"hb","text":"済み"}]},`+
			`{"id":"l","x":800,"y":2,"item":"@matomezu/list:shape-list","props":{"caption":"リスト"}}],"title":"1"}', 3, 'x'),
			('p2', '{"id":"p2","items":[{"id":"l","item":"@matomezu/list:shape-list","props":{"caption":"L"}}]}', 1, 'x')`,
	)
	db := open(t, path).(*sqlStorage).db.DB
	var body string
	var version int
	if err := db.QueryRow(`SELECT body, version FROM pages WHERE id = 'p1'`).Scan(&body, &version); err != nil {
		t.Fatal(err)
	}
	ids := regexp.MustCompile(`"id":"([0-9a-f]{10})"`).FindAllStringSubmatch(body, -1)
	if len(ids) != 6 {
		t.Fatalf("block ids = %v in %s", ids, body)
	}
	id := func(i int) string { return ids[i][1] }
	want := `{"id":"p1","items":[` +
		`{"id":"a","x":1,"y":2,"item":"@matomezu/box:shape-nest-box","w":200,"h":100,"props":{"color":"primary"},"shapes":[` +
		`{"id":"c","x":8,"y":60,"item":"@matomezu/box:shape-box","props":{},"blocks":[{"id":"` + id(0) + `","text":"**子**","align":"center"}]}],` +
		`"blocks":[{"id":"` + id(1) + `","text":"**見出し**","align":"left"},{"id":"` + id(2) + `","text":"本文","align":"right","width":120}]},` +
		`{"id":"d","x":300,"y":2,"item":"@matomezu/box:shape-box","props":{"vAlign":"top"},"blocks":[{"id":"` + id(3) + `","text":"だけ","align":"left"}]},` +
		`{"id":"e","x":400,"y":2,"item":"@matomezu/box:shape-box","props":{"vAlign":"bottom"}},` +
		`{"id":"f","x":500,"y":2,"item":"@matomezu/box:shape-box","props":{}},` +
		`{"id":"g","x":600,"y":2,"item":"@matomezu/box:shape-box","props":{},"blocks":[{"id":"` + id(4) + `","text":"**両**","align":"center"},{"id":"` + id(5) + `","text":"方","align":"left"}]},` +
		`{"id":"h","x":700,"y":2,"item":"@matomezu/box:shape-box","props":{},"blocks":[{"id":"hb","text":"済み"}]},` +
		`{"id":"l","x":800,"y":2,"item":"@matomezu/list:shape-list","props":{"caption":"リスト"}}],"title":"1"}`
	if body != want || version != 4 {
		t.Fatalf("p1 = %s (%d)\nwant %s", body, version, want)
	}
	if !json.Valid([]byte(body)) {
		t.Fatalf("not json: %s", body)
	}
	if err := db.QueryRow(`SELECT version FROM pages WHERE id = 'p2'`).Scan(&version); err != nil || version != 1 {
		t.Fatalf("p2 version = %d, %v", version, err)
	}
}
