package server

import (
	"encoding/json"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestPanelOnePerConversation(t *testing.T) {
	t.Parallel()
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
	t.Parallel()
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
	t.Parallel()
	p := NewPaneTabs()
	opened := make(chan string, 1)
	s := newServerWith(t, Options{Panes: p, Open: func(url string) error {
		opened <- url
		return nil
	}})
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
	var hello struct{ Client string }
	if err := json.Unmarshal([]byte(events[1].Data), &hello); err != nil || hello.Client == "" {
		t.Fatalf("hello = %s", events[1].Data)
	}
	for path, body := range map[string]string{
		"api/log":             `{"client":"` + hello.Client + `","lines":[]}`,
		"api/warnings":        `{"client":"` + hello.Client + `","warnings":[]}`,
		"api/ai-edit-tickets": `{"act":"a","places":["p"],"outcome":"seen"}`,
	} {
		in.Path, in.Body = path, body
		if out := call("request"); out.Status != 200 {
			t.Errorf("%s = %d %s", path, out.Status, out.Body)
		}
	}
	in.Path, in.Body = "api/pane/open", "{}"
	if call("request").Status != 403 {
		t.Fatal("open without a press")
	}
	in.Input = paneSeq(t, p, in.Key)
	if out := call("request"); out.Status != 200 || !strings.Contains(out.Body, `"ok":true`) || len(opened) != 1 {
		t.Fatalf("open = %d %s", out.Status, out.Body)
	}
	in.Input = ""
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
	in.Input = paneSeq(t, p, in.Key)
	checkPanelApproval(t, s.URL, func(action string) string {
		in.Body = `{"client":"c1","actions":[` + action + `]}`
		return call("request").Body
	})
 in.Mode = "inline"
 call("sync")
	if call("request").State != "refused" {
		t.Fatal("hidden panel may not send")
	}
}

// 通常のブラウザで用意した架空の仕事を、横の画面から回答・送信して承認する。
func checkPanelApproval(t *testing.T, url string, press func(string) string) {
	t.Helper()
	a := joinedIn(t, url, "LA", "100", "SA", "ひよこ")
	noticeOf(t, url, a)
	project := projectOf(t, url)
	_, added := postPerform(t, url, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`)
	if !strings.Contains(added, `"ok":true`) {
		t.Fatal(added)
	}
	opened, _ := call(t, "POST", url+"/api/ai/perform", `{"action":"@matomezu/question:question-ask","args":{"title":"確認","review":{"kind":"process","checked":"足した","result":"通った"},"questions":[{"title":"鳥","question":"取り込む？"}]}}`, map[string]string{aiwire.ParticipantHeader:a})
	for sheet, r := range recordsOf(t, url, "@matomezu/base:answer-sheet") {
		d, ok := r["delivery"].(map[string]any)
		if !ok {
			continue
		}
		book := r["book"].(string)
		answer := `{"action":"@matomezu/base:answer-sheet-answer","on":{"record":"`+sheet+`"},"args":{"book":"`+book+`","page":"`+d["page"].(string)+`","answer":{"chosen":["`+d["choice"].(string)+`"]}}}`
		submit := `{"action":"@matomezu/base:answer-sheet-settle","args":{"sheet":"`+sheet+`","book":"`+book+`","outcome":"submitted"}}`
		for _, action := range []string{answer, submit} {
			if got := press(action); !strings.Contains(got,`"ok":true`) {
				t.Fatalf("panel approval: %.300s",got)
			}
		}
		if got := press(submit); strings.Contains(got,`"ok":true`) {
			t.Fatal("duplicate approval accepted")
		}
		var ticket struct{ Result struct{ Ticket string } }
		if json.Unmarshal([]byte(added), &ticket) != nil || ticket.Result.Ticket == "" {
			t.Fatal(added)
		}
		closeRequest, _ := call(t, "POST", url+"/api/ai/perform", `{"action":"@matomezu/base:close-request-open","args":{"title":"閉じてよいか","checked":[],"unchecked":[]}}`, map[string]string{aiwire.ParticipantHeader: a})
		if !strings.Contains(closeRequest, `"ok":true`) {
			t.Fatal(closeRequest)
		}
		complete := `{"action":"@matomezu/taskboard:ticket-complete","on":{"record":"` + ticket.Result.Ticket + `"},"args":{}}`
		if got := press(complete); !strings.Contains(got, `"ok":true`) {
			t.Fatal(got)
		}
		if got := press(complete); strings.Contains(got, `"ok":true`) {
			t.Fatal("duplicate completion accepted")
		}
		return
	}
	t.Fatalf("no sheet: %.300s",opened)
}
