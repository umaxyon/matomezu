package server

import (
	"encoding/json"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"sync"
	"testing"
	"time"
)

func TestPanelOnePerConversation(t *testing.T) {
	p := NewPaneTabs()
	now := time.Now()
	p.now = func() time.Time { return now }
	in := aiwire.PanelCall{Session: "one", Step: "show"}
	state := func(want string) string {
		t.Helper()
		if in.Step=="show" {p.Start(aiwire.PaneCall{Session:in.Session,Call:"show",Panel:true,Seconds:30});defer p.End(in.Session,"show")}
  got, _ := p.panelStep(in)
		if got.State != want {
			t.Fatalf("%s: got %s, want %s", in.Step, got.State, want)
		}
		return got.Ticket
	}
	in.Ticket = state("open")
	state("unknown")
	in.Step = "exchange"
	in.Mode = "fullscreen"
	in.Key = randomHex()
	in.Serial = 1
	in.Session = "other"
	state("refused")
	in.Session = "one"
	state("ready")
	state("refused")
	in.Step = "show"
	state("already")
	before := paneSeq(t, p, in.Key)
	in.Step = "sync"
	in.Mode = "inline"
	in.Serial++
	state("ready")
	if p.Holds(in.Key) {
		t.Fatal("hidden panel can send")
	}
	in.Step = "request"
	in.Serial++
	state("refused")
	in.Step = "show"
	state("revealing")
	in.Step = "sync"
	in.Serial++
	state("reveal")
	in.Mode = "fullscreen"
	in.Serial++
	state("ready")
	if p.Check(in.Key, before) != PaneOldInput {
		t.Fatal("old input can be reused")
	}
	in.Step = "request"
	in.Serial++
	state("ready")
	state("refused")
	now = now.Add(panelSilence)
	in.Serial++
	state("refused")
	in.Step = "show"
	state("unknown")
	p.VoidAll()
	in.Step = "sync"
	in.Serial++
	state("refused")
}

func TestPanelTicketOnlyOnce(t *testing.T) {
	p := NewPaneTabs()
	now := time.Now()
	p.now = func() time.Time { return now }
	for _, expired := range []bool{true, false} {
		key := randomHex()
		p.Start(aiwire.PaneCall{Session:key,Call:"show",Panel:true,Seconds:30})
 r, _ := p.panelStep(aiwire.PanelCall{Step: "show", Session: key})
		if expired {
			now = now.Add(paneMarkTTL)
		}
		var wg sync.WaitGroup
		results := make(chan bool, 8)
		for range cap(results) {
			wg.Go(func() {
				got, _ := p.panelStep(aiwire.PanelCall{Step: "exchange", Session: key, Key: randomHex(), Mode: "fullscreen", Serial: 1, Ticket: r.Ticket})
				results <- got.State == "ready"
			})
		}
		wg.Wait()
		close(results)
		winners := 0
		for ok := range results {
			if ok {
				winners++
			}
		}
		if expired && winners != 0 || !expired && winners != 1 {
			t.Errorf("expired %v accepted %d", expired, winners)
		}
	}
}

func TestPanelScreenRoutes(t *testing.T) {
	p := NewPaneTabs()
	s := newServerWith(t, Options{Panes: p})
	in := aiwire.PanelCall{Step: "show", Session: "a"}
	call := func(step string) aiwire.PanelResult {
		t.Helper()
		in.Step = step
		in.Serial++
		data, _ := json.Marshal(in)
		status, body := send(t, "POST", s.URL+"/"+aiwire.PanelPath, string(data), map[string]string{"Authorization": "Bearer secret", aiwire.CallSessionHeader: "a"})
		var got aiwire.PanelResult
		if status != 200 || json.Unmarshal([]byte(body), &got) != nil {
			t.Fatalf("%s: %d %.200s", step, status, body)
		}
		return got
	}
	if call("show").State!="unguarded" {t.Fatal("missing hook accepted")}
 p.Start(aiwire.PaneCall{Session:"a",Call:"show",Panel:true,Seconds:30})
 in.Ticket = call("show").Ticket
 p.End("a","show")
	in.Key = randomHex()
	in.Mode = "fullscreen"
	if call("exchange").State != "ready" {
		t.Fatal("no grant")
	}
	in.Ticket = ""
	events := call("events").Events
	if len(events) < 2 || events[0].Name != "pane" || events[1].Name != "hello" {
		t.Fatalf("missing hello: %v", events)
	}
	in.Method = "GET"
	in.Path = "api/data"
	if out := call("request"); out.Status != 200 || !json.Valid([]byte(out.Body)) {
		t.Fatalf("data %d", out.Status)
	}
	for _, path := range []string{"api/developer-log", "api/permission-asks/answer", "api/ai/view", "api/../api/data", "http://localhost/api/data"} {
		in.Path = path
		if call("request").Status != 403 {
			t.Fatal(path)
		}
	}
	in.Method = "POST"
	in.Path = "api/perform"
	in.Body = "{}"
	if call("request").Status != 403 {
		t.Fatal("write without a press")
	}
	in.Input = paneSeq(t, p, in.Key)
	if call("request").Status != 400 {
		t.Fatal("valid press did not reach input validation")
	}
	p.Start(aiwire.PaneCall{Session:"a",Call:"busy"})
 if call("request").Status!=403 {t.Fatal("write during tool")}
 p.End("a","busy")
 if call("request").Status!=403 {t.Fatal("old press after tool")}
 in.Mode = "inline"
 call("sync")
	if call("request").State != "refused" {
		t.Fatal("hidden panel may not send")
	}
}
