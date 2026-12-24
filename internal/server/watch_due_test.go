package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 通り道の無い会話には、watch を動かすよう伝え、無いままなら間をおいて伝え直す。つながったあとに切れれば、つなぎ直す猶予のあとに伝える
func TestWatchDueTellsAgainWhileLost(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	got, _ := call(t, "POST", s.URL+"/api/ai/join", `{"ai":"grok","model":"grok-build","env":"windows","link":"LA","sessionId":"SA"}`, map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: "SA"})
	var joined Joined
	if json.Unmarshal([]byte(got), &joined) != nil || joined.Participant == "" {
		t.Fatalf("join = %s", got)
	}
	a := joined.Participant
	ask := func(session string) string {
		got, _ := call(t, "POST", s.URL+"/api/ai/watch-due", `{"sessionId":"`+session+`"}`, nil)
		return got
	}
	want := func(when, session, due, reaches string) {
		t.Helper()
		if got := ask(session); !strings.Contains(got, `"due":`+due) || !strings.Contains(got, `"reaches":`+reaches) {
			t.Fatalf("%s: %s", when, got)
		}
	}
	want("another conversation", "SX", "false", "false")
	want("no watch yet, before the user accepts", "SA", "true", "false")
	want("told already", "SA", "false", "false")
	if out := acceptIn(t, s.URL, a, makeRoom(t, s.URL, "ひよこ")); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("accept = %s", out)
	}
	want("accepted, told already", "SA", "false", "false")
	line := hub.OpenWakesWith("", "", "SA", WakeLimits{})
	want("connected", "SA", "false", "true")
	hub.CloseWakes(line)
	want("just lost", "SA", "false", "false")
	hub.mu.Lock()
	hub.wakeLostAt[a] = time.Now().Add(-2 * wakeLostGrace)
	hub.mu.Unlock()
	want("lost", "SA", "true", "false")
	want("lost, told already", "SA", "false", "false")
	hub.mu.Lock()
	hub.watchToldAt[a] = time.Now().Add(-watchToldEvery)
	hub.mu.Unlock()
	want("still lost", "SA", "true", "false")
	want("still lost, told again", "SA", "false", "false")
	talk := func() string {
		got, _ := call(t, "POST", s.URL+"/api/ai/watch-due", `{"sessionId":"SA","talked":true}`, nil)
		return got
	}
	if first, again := talk(), talk(); !strings.Contains(first, `"due":true`) || !strings.Contains(again, `"due":true`) {
		t.Fatalf("the user talked: %s, then %s", first, again)
	}
	want("after the user talked", "SA", "false", "false")
	hub.OpenWakesWith("", "", "SA", WakeLimits{})
	if got := talk(); !strings.Contains(got, `"due":false`) {
		t.Fatalf("the user talked while the watch reaches: %s", got)
	}
}
