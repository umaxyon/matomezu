package server

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

const heldKind = "@matomezu/taskboard:project"

// laterIn は、種類 heldKind のフィールド name を、後読みフィールドにする（条件のフィールドは only）
func laterIn(hub *Hub, only string) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	k := hub.kinds[heldKind]
	k.HeldLater = &engine.HeldLater{Fields: []string{"name"}, OnlyWith: only}
	hub.kinds[heldKind] = k
}

// changedRecords は、つながり c に届いた最後の changed の records の、heldKind の行（id → レコード）
func changedRecords(t *testing.T, c *conn) map[string]map[string]json.RawMessage {
	t.Helper()
	got := map[string]map[string]json.RawMessage{}
	for _, ev := range drained(&client{conn: c}) {
		var change struct {
			Records []struct {
				Subject string
				ID      string
				Record  json.RawMessage
			}
		}
		if ev.name != "changed" || json.Unmarshal(ev.data, &change) != nil {
			continue
		}
		for _, r := range change.Records {
			var record map[string]json.RawMessage
			if r.Subject == heldKind && json.Unmarshal(r.Record, &record) == nil {
				got[r.ID] = record
			}
		}
	}
	return got
}

func renameProject(t *testing.T, hub *Hub, id, name string) {
	t.Helper()
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step("@matomezu/taskboard:project-update", `{"name":"`+name+`"}`, &engine.On{Record: id})}})
	if err != nil || !done.OK {
		t.Fatalf("project-update = %+v, %v", done, err)
	}
}

func isUnheld(r map[string]json.RawMessage) bool {
	_, name := r["name"]
	return string(r["@unheld"]) == "true" && !name && len(r["id"]) > 0
}

// 名乗らないレコードは後読みフィールドを抜いた行で、名乗ったレコードは中身ごと渡す（読みと知らせのどちらも）
func TestAWindowGetsWholeOnlyTheRecordsItHolds(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	id := bulkProject(t, hub, store, c)
	laterIn(hub, "")
	read := func(client string) map[string]json.RawMessage {
		records, _ := hub.Records(client)
		var r map[string]json.RawMessage
		if err := json.Unmarshal(records[heldKind][id], &r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	if r := read(c.id); !isUnheld(r) {
		t.Fatalf("a window that holds nothing read %s", r)
	}
	if r := read(""); string(r["name"]) != `"P"` || r["@unheld"] != nil {
		t.Fatalf("a read without a window = %s", r)
	}
	renameProject(t, hub, id, "Q")
	if r := changedRecords(t, c.conn)[id]; !isUnheld(r) {
		t.Fatalf("changed to a window that holds nothing = %s", r)
	}
	_, held, ok := hub.Hold(c.id, nil, []engine.RecordRef{{Subject: heldKind, ID: id}, {Subject: heldKind, ID: "gone"}})
	if !ok || len(held) != 1 || held[0]["id"] != id || held[0]["version"].(int64) != 2 {
		t.Fatalf("hold = %v, %v", held, ok)
	}
	var whole map[string]json.RawMessage
	if json.Unmarshal(held[0]["record"].(json.RawMessage), &whole) != nil || string(whole["name"]) != `"Q"` {
		t.Fatalf("hold = %s", held[0]["record"])
	}
	renameProject(t, hub, id, "R")
	if r := changedRecords(t, c.conn)[id]; string(r["name"]) != `"R"` || r["@unheld"] != nil {
		t.Fatalf("changed to a window that holds the record = %s", r)
	}
	if r := read(c.id); string(r["name"]) != `"R"` {
		t.Fatalf("a window that holds the record read %s", r)
	}
	// 名乗りをやめたら、また抜いた行
	hub.Hold(c.id, nil, nil)
	if r := read(c.id); !isUnheld(r) {
		t.Fatalf("after letting go, read %s", r)
	}
	// 条件のフィールドが無いレコードは、中身ごと
	laterIn(hub, "nothing")
	if r := read(c.id); string(r["name"]) != `"R"` || r["@unheld"] != nil {
		t.Fatalf("a record without the field of onlyWith = %s", r)
	}
}

// 見せない種類のレコードは、ビジターの窓が名乗っても渡さない
func TestAVisitorCannotHoldARecordOfAKindNotShownToVisitors(t *testing.T) {
	t.Parallel()
	hub, store, c := bulkHub(t)
	id := bulkProject(t, hub, store, c)
	v := hub.JoinVisitor("k")
	cleanup(t, func() { hub.Leave(v) })
	hold := func(shown bool) int {
		hub.mu.Lock()
		k := hub.kinds[heldKind]
		k.Visitor = shown
		hub.kinds[heldKind] = k
		hub.mu.Unlock()
		_, held, ok := hub.Hold(v.id, nil, []engine.RecordRef{{Subject: heldKind, ID: id}})
		if !ok {
			t.Fatal("the visitor window is not known")
		}
		return len(held)
	}
	if n := hold(true); n != 1 {
		t.Fatalf("a visitor held %d records of a kind shown to visitors", n)
	}
	if n := hold(false); n != 0 {
		t.Fatalf("a visitor held %d records of a kind not shown to visitors", n)
	}
}

// 抜き方は、窓（web/src/core/held-records.ts の unheldRecordOf）と同じ。同じ表を test/core/held-records.test.ts も読む
func TestUnheldRecordFollowsTheTableTheWindowFollows(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("testdata/unheld-records.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Why    string
		Later  engine.HeldLater
		Record json.RawMessage
		Row    map[string]any
	}
	if err := json.Unmarshal(raw, &cases); err != nil || len(cases) == 0 {
		t.Fatal(len(cases), err)
	}
	for _, c := range cases {
		out, err := unheldRecord(&c.Later, c.Record)
		var row map[string]any
		if err != nil || json.Unmarshal(out, &row) != nil || !reflect.DeepEqual(row, c.Row) {
			t.Errorf("%s: %s, %v", c.Why, out, err)
		}
	}
}

// ステージエントリを省いた名乗りは、前に名乗ったステージエントリを変えず、ページを返さない
func TestHoldingOnlyRecordsKeepsTheEntries(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t, heldOther)
	hub.Hold(c.id, []string{"b1"}, nil)
	if pages, held, ok := hub.Hold(c.id, nil, nil); !ok || pages != nil || held == nil {
		t.Fatalf("hold = %v, %v, %v", pages, held, ok)
	}
	placeOnBoth(t, hub)
	if got := changedPages(t, c); got["p1"]["unheld"] != nil || string(got["q1"]["unheld"]) != "true" {
		t.Fatalf("pages = %v", got)
	}
}
