package server

import (
	"encoding/json"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

const heldOther = `{"id":"b2","title":"U","lineup":[{"kind":"page","id":"q1","type":"@matomezu/drawing:drawing","title":"Q","paper":"@matomezu/base:a4","orientation":"landscape"}]}`

// changedPages は、窓 c に届いた最後の changed の pages（id → 行）
func changedPages(t *testing.T, c *client) map[string]map[string]json.RawMessage {
	t.Helper()
	var got map[string]map[string]json.RawMessage
	for _, ev := range drained(c) {
		if ev.name != "changed" {
			continue
		}
		var change struct {
			Pages []struct {
				ID   string                     `json:"id"`
				Page map[string]json.RawMessage `json:"page"`
			} `json:"pages"`
		}
		if err := json.Unmarshal(ev.data, &change); err != nil {
			t.Fatal(err)
		}
		got = map[string]map[string]json.RawMessage{}
		for _, p := range change.Pages {
			got[p.ID] = p.Page
		}
	}
	if got == nil {
		t.Fatal("no changed")
	}
	return got
}

// 2 冊のページに形を置くバルクを行う
func placeOnBoth(t *testing.T, hub *Hub) {
	t.Helper()
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p1"}, "k1"),
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "q1"}, "k2"),
	}})
	if err != nil || !done.OK {
		t.Fatalf("perform = %+v, %v", done, err)
	}
}

// 中身を持つ物を名乗った窓には、その中のページだけを中身ごと、ほかのページはページメタだけ（unheld）で知らせる。何も名乗っていない窓には全部をページメタだけ
func TestChangedSendsPageMetaToAWindowThatDoesNotHoldThePage(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t, heldOther)
	other := hub.Join("")
	cleanup(t, func() { hub.Leave(other.conn) })
	<-other.ch // hello
	pages, _, ok := hub.Hold(c.id, []string{"b1"}, nil)
	if !ok || len(pages) != 1 || pages[0]["id"] != "p1" {
		t.Fatalf("hold = %v, %v", pages, ok)
	}
	placeOnBoth(t, hub)
	got := changedPages(t, c)
	if _, held := got["p1"]["items"]; !held || got["p1"]["unheld"] != nil {
		t.Fatalf("p1 = %s; want the whole page", got["p1"])
	}
	if _, items := got["q1"]["items"]; items || string(got["q1"]["unheld"]) != "true" || string(got["q1"]["title"]) != `"Q"` {
		t.Fatalf("q1 = %v; want the page meta", got["q1"])
	}
	none := changedPages(t, other)
	if string(none["p1"]["unheld"]) != "true" || string(none["q1"]["unheld"]) != "true" {
		t.Fatalf("pages to a window that named nothing = %v", none)
	}
}

// 名乗り直したら、名乗った後の知らせから、新しく持つ物のページを中身ごと知らせる。知らない窓の名乗りは断る
func TestHoldAgainChangesWhatIsSentWhole(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t, heldOther)
	hub.Hold(c.id, []string{"b1"}, nil)
	pages, _, _ := hub.Hold(c.id, []string{"b2"}, nil)
	if len(pages) != 1 || pages[0]["id"] != "q1" {
		t.Fatalf("hold = %v", pages)
	}
	placeOnBoth(t, hub)
	got := changedPages(t, c)
	if string(got["p1"]["unheld"]) != "true" || got["q1"]["unheld"] != nil {
		t.Fatalf("pages = %v", got)
	}
	if _, _, ok := hub.Hold("nobody", nil, nil); ok {
		t.Fatal("hold by an unknown window was taken")
	}
}

// screenPages は ScreenRows(client) のページ（id → 行）
func screenPages(t *testing.T, hub *Hub, client string) map[string]map[string]json.RawMessage {
	t.Helper()
	pages, _, _ := hub.ScreenRows(client)
	got := map[string]map[string]json.RawMessage{}
	for _, p := range pages {
		var row map[string]json.RawMessage
		if err := json.Unmarshal(p.Body, &row); err != nil {
			t.Fatal(err)
		}
		got[p.ID] = row
	}
	return got
}

// 窓の id を添えて読むと、名乗った物のページは中身ごと、ほかはページメタだけ。名乗る前に読んだ窓は何も中身を持たない窓になり、知らせもページメタだけになる。
// 名乗りが先に届いても、読むのは名乗りを上書きしない
func TestScreenRowsForAWindowSendsPageMetaOutsideWhatItHolds(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t, heldOther)
	first := screenPages(t, hub, c.id)
	if string(first["p1"]["unheld"]) != "true" || string(first["q1"]["unheld"]) != "true" {
		t.Fatalf("before holding = %v", first)
	}
	placeOnBoth(t, hub)
	if got := changedPages(t, c); string(got["p1"]["unheld"]) != "true" {
		t.Fatalf("a window that read with its id got p1 = %v", got["p1"])
	}
	hub.Hold(c.id, []string{"b1"}, nil)
	got := screenPages(t, hub, c.id)
	if _, held := got["p1"]["items"]; !held || got["p1"]["unheld"] != nil {
		t.Fatalf("p1 = %v; want the whole page", got["p1"])
	}
	if _, items := got["q1"]["items"]; items || string(got["q1"]["unheld"]) != "true" {
		t.Fatalf("q1 = %v; want the page meta", got["q1"])
	}
}

// 窓の id が無いか知らない窓なら、全部のページを中身ごと読む
func TestScreenRowsWithoutAKnownWindowSendsEveryPageWhole(t *testing.T) {
	t.Parallel()
	hub, _, _ := bulkHub(t, heldOther)
	for _, client := range []string{"", "nobody"} {
		for id, row := range screenPages(t, hub, client) {
			if row["unheld"] != nil {
				t.Fatalf("client %q: %s = %v", client, id, row)
			}
		}
	}
}
