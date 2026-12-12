package server

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 自分で読み直せる分だけが古い会話には、部品が訊いたら同じ印に 1 度だけ読み直すと答える。読み直したあとも同じ印で古いと 2 度届けば、起動し直しが要ると窓に知らせる
// （AI には伝えない）。古いと届かなくなれば消える
func TestPluginUpdateReloadsOnceThenAsksForARestart(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	talk := func(body string) string {
		got, _ := call(t, "POST", s.URL+"/api/ai/talked", body, nil)
		return got
	}
	due := func() string {
		got, _ := call(t, "POST", s.URL+"/api/ai/reload-due", `{"sessionId":"SA"}`, nil)
		return got
	}
	pending := func() string { return hub.ParticipantLive()[a].PendingUpdate }

	if got := talk(`{"sessionId":"SA","pendingUpdate":"reload","installed":"r1/m1"}`); strings.Contains(got, "restart this AI program") {
		t.Fatalf("talked told a restart before reloading: %s", got)
	}
	if got := pending(); got != "" {
		t.Fatalf("pendingUpdate before reloading = %q", got)
	}
	if got := due(); !strings.Contains(got, `"reload":true`) {
		t.Fatalf("reload-due = %s", got)
	}
	if got := due(); !strings.Contains(got, `"reload":false`) {
		t.Fatalf("reload-due again = %s", got)
	}
	if got := pending(); got != "" {
		t.Fatalf("pendingUpdate right after reloading = %q", got)
	}
	// 読み直したのに、同じ印でまだ古い。1 度目は読み直しの最中に割り込んだ話しかけかもしれないので、まだ決めない
	if got := talk(`{"sessionId":"SA","pendingUpdate":"reload","installed":"r1/m1"}`); strings.Contains(got, "restart this AI program") || pending() != "" {
		t.Fatalf("one stale report after reloading counted as a failed reload: %s", got)
	}
	if got := talk(`{"sessionId":"SA","pendingUpdate":"reload","installed":"r1/m1"}`); strings.Contains(got, "restart this AI program") {
		t.Fatalf("talked after a reload that did not take told the AI: %s", got)
	}
	if got := pending(); got != "restart" {
		t.Fatalf("pendingUpdate after a reload that did not take = %q", got)
	}
	if got := due(); !strings.Contains(got, `"reload":false`) {
		t.Fatalf("reload-due after a reload that did not take = %s", got)
	}
	// 起動し直した会話は古いと届けない
	talk(`{"sessionId":"SA"}`)
	if got := pending(); got != "" {
		t.Fatalf("pendingUpdate after the restart = %q", got)
	}
}

// 起動し直さないと入らない分が古い会話は、すぐ窓に知らせ、読み直すとは答えない。利用者が話しかけたターンにも AI には伝えない
func TestPluginUpdateRestartIsShownOnlyOnTheScreen(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	for _, body := range []string{
		`{"sessionId":"SA","woken":true,"pendingUpdate":"restart","installed":"r1/m2"}`,
		`{"sessionId":"SA","pendingUpdate":"restart","installed":"r1/m2"}`,
		`{"sessionId":"SA","pendingUpdate":"restart","installed":"r2/m3"}`,
	} {
		if got, _ := call(t, "POST", s.URL+"/api/ai/talked", body, nil); strings.Contains(got, "restart this AI program") || strings.Contains(got, "matomezu was updated") {
			t.Fatalf("talked %s told the AI: %s", body, got)
		}
	}
	if p := hub.ParticipantLive()[a].PendingUpdate; p != "restart" {
		t.Fatalf("pendingUpdate = %q", p)
	}
	if due, _ := call(t, "POST", s.URL+"/api/ai/reload-due", `{"sessionId":"SA"}`, nil); !strings.Contains(due, `"reload":false`) {
		t.Fatalf("reload-due = %s", due)
	}
}

// MCP が本体の入れ替わりを添えた参加者は、窓に起動し直しが要ると知らせる。話しかけのフックが部品は古くないと届けても消えず、
// 入れ替わりを添えない MCP の呼び出し（起動し直した会話の新しい MCP）で消える
func TestMCPExeReplacedAsksForARestartUntilACallWithoutIt(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	pending := func() string { return hub.ParticipantLive()[a].PendingUpdate }

	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.ParticipantHeader: a, aiwire.ExeReplacedHeader: "1"})
	if got := pending(); got != "restart" {
		t.Fatalf("pendingUpdate after a replaced MCP's call = %q", got)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA"}`, nil); strings.Contains(got, "restart") || pending() != "restart" {
		t.Fatalf("talked without a stale plugin cleared it: %s, %q", got, pending())
	}
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.ParticipantHeader: a})
	if got := pending(); got != "" {
		t.Fatalf("pendingUpdate after a call without it = %q", got)
	}
}
