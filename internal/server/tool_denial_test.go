package server

import (
	"strings"
	"testing"
	"time"
)

// 断られて止まったかは、断られたツールを最後にターンが終わったかで決まる。印は、親の会話がツールを使うか、利用者が話しかけるか、印を消すまで残る
func TestAnAIStoppedByARefusalIsTold(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	hub.Join("")
	p := joinedIn(t, s.URL, "L1", "100", "S1", "ひよこ")
	post := func(path, body string) {
		t.Helper()
		call(t, "POST", s.URL+path, body, nil)
	}
	steps := map[string]func(){
		"refused": func() {
			post("/api/ai/tool-denied", `{"sessionId":"S1","id":"t1","call":{"kind":"command","text":"git push --secret"},"reason":"not asked"}`)
		},
		"ends on it":      func() { post("/api/ai/context-use", `{"sessionId":"S1","event":"turn-ended","lastTools":["t0","t1"]}`) },
		"ends on another": func() { post("/api/ai/context-use", `{"sessionId":"S1","event":"turn-ended","lastTools":["t2"]}`) },
		"uses a tool":     func() { post("/api/ai/context-use", `{"sessionId":"S1","event":"tool-used","tool":"k"}`) },
		"a subagent's tool": func() {
			post("/api/ai/context-use", `{"sessionId":"S1","event":"tool-used","tool":"k","subagent":true}`)
		},
		"the user opens matomezu with the button": func() {
			post("/api/ai/open-choice", `{"sessionId":"S1","press":true}`)
			post("/api/ai/context-use", `{"sessionId":"S1","event":"tool-used","tool":"k"}`)
			post("/api/ai/open-choice", `{"sessionId":"S1","done":true,"tools":1}`)
		},
		"woken":          func() { post("/api/ai/talked", `{"sessionId":"S1","woken":true}`) },
		"the user talks": func() { post("/api/ai/talked", `{"sessionId":"S1"}`) },
		"another conversation": func() {
			hub.mu.Lock()
			defer hub.mu.Unlock()
			hub.bindSession(p, "S2", boundByJoin, aiProgram{})
			hub.bindSession(p, "S1", boundByJoin, aiProgram{})
		},
		"cleared mark": func() { post("/api/tool-denials/dismiss", `{"id":"t1"}`) },
	}
	for _, c := range []struct {
		steps []string
		want  bool
	}{
		{[]string{"refused"}, false},
		{[]string{"refused", "ends on it"}, true},
		{[]string{"refused", "uses a tool", "ends on another"}, false},
		{[]string{"refused", "uses a tool", "ends on another", "ends on it"}, false}, // 忘れた断りでは止まらない
		{[]string{"refused", "a subagent's tool", "ends on it"}, true},
		{[]string{"refused", "ends on it", "a subagent's tool"}, true},
		{[]string{"refused", "ends on it", "the user opens matomezu with the button"}, true},
		{[]string{"refused", "ends on it", "the user opens matomezu with the button", "uses a tool"}, false},
		{[]string{"refused", "ends on it", "woken"}, true},
		{[]string{"refused", "ends on it", "woken", "ends on it"}, true},
		{[]string{"refused", "ends on it", "woken", "uses a tool"}, false},
		{[]string{"refused", "ends on it", "the user talks"}, false},
		{[]string{"refused", "ends on it", "the user talks", "ends on it"}, false},
		{[]string{"refused", "ends on it", "cleared mark"}, false},
		{[]string{"refused", "ends on it", "another conversation"}, false},
	} {
		hub.mu.Lock()
		hub.forgetDenialsLocked(p)
		hub.mu.Unlock()
		for _, name := range c.steps {
			steps[name]()
		}
		hub.mu.Lock()
		notes := hub.toolDenialsLocked()
		hub.mu.Unlock()
		if (len(notes) == 1) != c.want {
			t.Fatalf("%v: denials %v, want stopped %v", c.steps, notes, c.want)
		}
		// 中身は、止まっている間だけ窓が読める
		if out, _ := call(t, "GET", s.URL+"/api/tool-denials/t1", "", nil); strings.Contains(out, "git push --secret") != c.want {
			t.Fatalf("%v: the content = %s", c.steps, out)
		}
	}
}

// 断られて止まっている間は、作業中のまま動かなくても停滞にせず、ターンの終わりにも何も頼まない。印を消すと、ふつうの停滞に戻る
func TestAStoppedAIIsNotNudged(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	p := joinedIn(t, s.URL, "L1", "100", "S1", "ひよこ")
	noticeOf(t, s.URL, p)
	project := projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-add = %d %s", code, got)
	}
	call(t, "POST", s.URL+"/api/ai/tool-denied", `{"sessionId":"S1","id":"t1","call":{"kind":"tool","name":"X","text":"{}"}}`, nil)
	call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"S1","event":"turn-ended","lastTools":["t1"]}`, nil)
	if got, err := hub.TurnEndDue("S1"); err != nil || got != "" {
		t.Fatalf("asked at the end of the turn: %q %v", got, err)
	}
	if err := hub.CheckStalls(time.Now().Add(13 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	if hub.ParticipantLive()[p].Stalled {
		t.Fatal("stalled while stopped by a refusal")
	}
	call(t, "POST", s.URL+"/api/tool-denials/dismiss", `{"id":"t1"}`, nil)
	if err := hub.CheckStalls(time.Now().Add(13 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	if !hub.ParticipantLive()[p].Stalled {
		t.Fatal("not stalled after the mark was cleared")
	}
}
