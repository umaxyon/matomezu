package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 利用者が AI のワークルームを担当にしてチケットを足すと、その AI に常駐メッセージ（カレントチケットが変わった）が届く。
// AI が自分を担当にしたときは、自分には届かない
func TestHostMessageWakesTheAssignedAI(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"x","lane":"Doing","assignees":["すずめ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	woke := wakes(hub, hub.OpenWakesWith("200", "", "", WakeLimits{}))
	if len(woke) != 1 || !strings.HasPrefix(woke[0], `matomezu (from plugin @matomezu/base): "Your current work is now`) {
		t.Fatalf("wakes of すずめ = %q", woke)
	}
	got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"y","lane":"Doing","assignees":["ひよこ"]}}`, map[string]string{aiwire.ParticipantHeader: a})
	if !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ticket-add by AI = %s", got)
	}
	// 行った AI 自身には、結果の知らせで、起こす知らせと同じ出どころの頭を付けて渡す
	if !strings.Contains(got, `matomezu (from plugin @matomezu/base): \"Your current work is now`) {
		t.Fatalf("the notice of ひよこ = %s", got)
	}
	if woke := wakes(hub, hub.OpenWakesWith("100", "", "", WakeLimits{})); len(woke) != 0 {
		t.Fatalf("wakes of ひよこ = %q", woke)
	}
}

// 断られたアクションバルクの常駐メッセージは送らない
func TestARefusedBulkSendsNoHostMessage(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	wakes(hub, hub.OpenWakesWith("200", "", "", WakeLimits{}))
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
	_, got := postPerform(t, s.URL,
		`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"x","lane":"Doing","assignees":["すずめ"]}}`,
		`{"action":"@matomezu/taskboard:ticket-add","args":{"project":"no-such-project","name":"y","lane":"Doing"}}`)
	// 1 つ目を行ったあと、2 つ目が行うときに断る
	if !strings.Contains(got, `"reason":"refused","detail":"the project is not there"`) {
		t.Fatalf("the bulk was not refused by the second step: %s", got)
	}
	if woke := wakes(hub, hub.OpenWakesWith("200", "", "", WakeLimits{})); len(woke) != 0 {
		t.Fatalf("wakes of すずめ = %q", woke)
	}
}

// 参加の確定した AI のいないワークルームへの常駐メッセージは、送らず、アクションバルクも断らない
func TestHostMessageToAnEmptyWorkroomIsNotSent(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	newRoom(t, s.URL, "からす")
	var project string
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:project") {
		project = id
	}
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"x","lane":"Doing","assignees":["からす"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	for p, q := range hub.wakeQueue {
		if len(q) > 0 {
			t.Fatalf("queued for %s: %+v", p, q)
		}
	}
}

// ワークルームを消すと、エンジンに渡していなかったワークルーム自身のブックの行を常駐が足して行い直し、そのブックを完全に消す
func TestRemovingAWorkroomPurgesItsBook(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/markdown:markdown","title":"memo"}}`, map[string]string{aiwire.ParticipantHeader: a})
	got = fullIDs(hub, got)
	var added struct {
		OK     bool
		Result struct{ Book string }
	}
	if json.Unmarshal([]byte(got), &added) != nil || !added.OK || added.Result.Book == "" {
		t.Fatalf("worker-page-add = %s", got)
	}
	var room, occupant string
	for id, r := range recordsOf(t, s.URL, "@matomezu/base:participant") {
		occupant, room = id, r["workroom"].(string)
	}
	hub.mu.Lock()
	had := hub.hasBook(added.Result.Book)
	hub.mu.Unlock()
	if !had {
		t.Fatal("the worker book is not there")
	}
	if code, out := postPerform(t, s.URL, `{"action":"@matomezu/base:workroom-remove","args":{"occupant":"`+occupant+`"},"on":{"record":"`+room+`"}}`); code != 200 || !strings.Contains(out, `"ok":true`) {
		t.Fatalf("workroom-remove = %d %s", code, out)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if hub.hasBook(added.Result.Book) {
		t.Fatal("the worker book is still there")
	}
}
