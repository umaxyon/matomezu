package server

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// clearListed を名乗った通り道の会話のクリアは、同じ AI のプログラムがクリアできると伝えたセッションだけでできる。伝えが無い・古い・ほかのプログラムの伝えではできない。
// 名乗らない通り道（ほかの AI の部品・古い部品）は、伝えを見ずにできる。会話のコンパクトは伝えに関わらない
func TestClearNeedsAToldSessionOnlyOnListedLines(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "S1", "すずめ")
	both := []string{aiwire.RefreshClear, aiwire.RefreshCompact}
	compact := []string{aiwire.RefreshCompact}
	now := time.Now()
	for _, c := range []struct {
		name   string
		listed bool
		host   string
		told   []string
		at     time.Time
		want   []string
	}{
		{"told", true, "200", []string{"S9", "S1"}, now, both},
		{"not in the list", true, "200", []string{"S9"}, now, compact},
		{"never told", true, "200", nil, now, compact},
		{"another program told", true, "300", []string{"S1"}, now, compact},
		{"too old", true, "200", []string{"S1"}, now.Add(-clearableKeep), compact},
		{"line without the list", false, "200", nil, now, both},
	} {
		line := hub.OpenWakesWith("200", "", "", WakeLimits{Refresh: both, ClearListed: c.listed})
		hub.NoteClearable(aiProgram{Host: c.host}, c.told, c.at)
		if got := hub.ParticipantLive()[b].RefreshModes; !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
		hub.NoteClearable(aiProgram{Host: c.host}, nil, now)
		hub.CloseWakes(line)
	}
}

// 伝えの口と watch の問い合わせがつながっていて、クリアできない会話の頼みは初めから断る
func TestRefreshRequestIsRefusedUntilTheSessionIsClearable(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "S1", "すずめ")
	openWatch(t, s.URL, "host=200&refresh=clear&clearListed=1")
	ask := func() string {
		got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, map[string]string{aiwire.ParticipantHeader: b})
		return got
	}
	if got := ask(); !strings.Contains(got, "has not told matomezu") {
		t.Fatalf("not told: %s", got)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/clearable", `{"host":"200","sessions":["S1"]}`, nil); got != "{}" {
		t.Fatalf("clearable = %s", got)
	}
	if got := ask(); strings.Contains(got, "has not told matomezu") {
		t.Fatalf("told: %s", got)
	}
}

// 引継ぎの頼みを積んだあと、画面が閉じて（常駐を起動し直して）クリアできなくなっても、頼みは捨てずに残し、後ろの知らせは待たせない。クリアできるようになったら渡す
func TestQueuedHandoffWaitsUntilTheSessionIsClearableAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	b := joinedIn(t, s.URL, "LB", "200", "S1", "すずめ")
	noticeOf(t, s.URL, b)
	line := hub.OpenWakesWith("200", "", "", WakeLimits{Refresh: []string{aiwire.RefreshClear}, ClearListed: true})
	defer hub.CloseWakes(line)
	p := aiProgram{Host: "200"}
	hub.NoteClearable(p, []string{"S1"}, time.Now())
	project := projectOf(t, s.URL)
	for _, name := range []string{"b1", "b2"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing"}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	ids := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		ids[r["name"].(string)] = id
	}
	for _, name := range []string{"b1", "b2"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-update","args":{"assignees":["すずめ"],"makeCurrent":true},"on":{"record":"`+ids[name]+`"}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("makeCurrent %s = %d %s", name, code, got)
		}
	}
	hub.NoteClearable(p, nil, time.Now())
	hub.mu.Lock()
	hub.enqueueWake(wakeItem{participant: b, kind: wakeMessage, line: "LATER"})
	hub.mu.Unlock()
	given := func() string {
		var got []string
		for {
			w, ok := hub.nextWake(line, time.Now())
			if !ok {
				return strings.Join(got, "\n")
			}
			got = append(got, w.Text)
			hub.AckWake(line.id, w.ID, aiwire.WakeDelivered, time.Now())
		}
	}
	if got := given(); strings.Contains(got, "You left") || !strings.Contains(got, "LATER") {
		t.Fatalf("while no screen can clear it: %s", got)
	}
	hub.NoteClearable(p, []string{"S1"}, time.Now())
	if got := given(); strings.Count(got, "You left") != 1 {
		t.Fatalf("clearable again: %s", got)
	}
}
