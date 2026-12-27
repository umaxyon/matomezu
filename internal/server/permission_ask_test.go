package server

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

const permissionSecret = "rm -rf ./very-secret-folder"

// permissionWorld は、窓が 1 つ開いた常駐と、参加した「ひよこ」（セッション S1）と、フックの待ちの始め方・窓が知る並びの読み方
func permissionWorld(t *testing.T) (url string, hub *Hub, p string, ask func(tool string) <-chan string, waiting func(n int) []PermissionAsk) {
	t.Helper()
	s, hub := joinWorld(t, joinStore(t))
	hub.Join("")
	p = joinedIn(t, s.URL, "L1", "100", "S1", "ひよこ")
	ask = func(tool string) <-chan string {
		t.Helper()
		call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"S1","event":"permission-asked","tool":"`+tool+`"}`, nil)
		got := make(chan string, 1)
		go func() {
			out, _ := call(t, "POST", s.URL+"/"+aiwire.PermissionWaitPath, `{"sessionId":"S1","tool":"`+tool+`","call":{"kind":"command","text":"`+permissionSecret+`"}}`, nil)
			got <- strings.TrimSpace(out)
		}()
		return got
	}
	waiting = func(n int) []PermissionAsk {
		t.Helper()
		var list []PermissionAsk
		for range 500 {
			hub.mu.Lock()
			list = hub.permissionAsksLocked()
			hub.mu.Unlock()
			if len(list) == n {
				return list
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("permission asks = %v, want %d", list, n)
		return nil
	}
	return s.URL, hub, p, ask, waiting
}

func gotAnswer(t *testing.T, got <-chan string, want string) {
	t.Helper()
	select {
	case out := <-got:
		if out != want {
			t.Fatalf("the hook got %s, want %s", out, want)
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("the hook still waits, want %s", want)
	}
}

// 窓で答えると、待っているフックがその答えを受け、許可待ちの印が下りる。同じ問いにもう 1 度は答えられない
func TestAPermissionIsAnsweredOnTheScreen(t *testing.T) {
	t.Parallel()
	url, hub, p, ask, waiting := permissionWorld(t)
	for _, c := range []struct{ answer, want string }{
		{`"decision":"allow"`, `{"decision":"allow"}`},
		{`"decision":"deny","message":"消さないで"`, `{"decision":"deny","message":"消さないで"}`},
	} {
		got := ask("A")
		list := waiting(1)
		if list[0].Participant != p {
			t.Fatalf("participant = %s, want %s", list[0].Participant, p)
		}
		if out, _ := call(t, "GET", url+"/api/permission-asks/"+list[0].ID, "", nil); !strings.Contains(out, permissionSecret) {
			t.Fatalf("the content = %s", out)
		}
		body := `{"id":"` + list[0].ID + `",` + c.answer + `}`
		if out, _ := call(t, "POST", url+"/api/permission-asks/answer", body, nil); !strings.Contains(out, `"ok":true`) {
			t.Fatalf("answer = %s", out)
		}
		gotAnswer(t, got, c.want)
		waiting(0)
		if hub.ParticipantLive()[p].AskingPermission {
			t.Fatal("still asking after the answer")
		}
		if out, _ := call(t, "POST", url+"/api/permission-asks/answer", body, nil); !strings.Contains(out, "not-pending") {
			t.Fatalf("the second answer = %s", out)
		}
		if out, _ := call(t, "GET", url+"/api/permission-asks/"+list[0].ID, "", nil); !strings.Contains(out, "not-pending") {
			t.Fatalf("the content after the answer = %s", out)
		}
	}
}

// 許可の問いが窓の外で終わった・待ちだけが終わったとき、フックは答えの無いまま終わる。待ちだけが終わったなら、許可待ちの印は残る
func TestAPermissionWaitEndsWithoutAnAnswer(t *testing.T) {
	t.Parallel()
	url, hub, p, ask, waiting := permissionWorld(t)
	event := func(body string) func() {
		return func() { call(t, "POST", url+"/api/ai/context-use", `{"sessionId":"S1",`+body+`}`, nil) }
	}
	for _, c := range []struct {
		name   string
		end    func()
		asking bool
	}{
		{"answered in the terminal", event(`"event":"permission-answered","tool":"A"`), false},
		{"answered, not known which", event(`"event":"permission-answered"`), false},
		{"the tool was used", event(`"event":"tool-used","tool":"A"`), false},
		{"the turn ended", event(`"event":"turn-ended","contextUse":"unknown"`), false},
		{"a turn started", func() { call(t, "POST", url+"/api/ai/talked", `{"sessionId":"S1"}`, nil) }, false},
		{"no window", func() {
			hub.mu.Lock()
			for _, w := range hub.clients {
				hub.drop(w.conn)
			}
			hub.answeringGoneAt = time.Now().Add(-windowGrace)
			hub.mu.Unlock()
		}, true},
	} {
		got := ask("A")
		waiting(1)
		c.end()
		gotAnswer(t, got, "{}")
		waiting(0)
		if on := hub.ParticipantLive()[p].AskingPermission; on != c.asking {
			t.Fatalf("%s: asking = %v, want %v", c.name, on, c.asking)
		}
	}
	// 窓が無ければ、初めから待たない
	gotAnswer(t, ask("A"), "{}")
}

// 常駐を止めるときは、待っているフックをすぐ終える（止めるのを待たせない）
func TestClosingEndsPermissionWaits(t *testing.T) {
	t.Parallel()
	_, hub, _, ask, waiting := permissionWorld(t)
	got := ask("A")
	waiting(1)
	hub.CloseAll()
	gotAnswer(t, got, "{}")
}

// 並んだ問いは別々に答えられる（鍵が同じでも）。1 件に答えても、ほかの待ちと許可待ちの印は残る
func TestPermissionsInARowAreAnsweredOneByOne(t *testing.T) {
	t.Parallel()
	_, hub, p, ask, waiting := permissionWorld(t)
	for _, tools := range [][2]string{{"A", "B"}, {"A", "A"}} {
		first := ask(tools[0])
		one := waiting(1)[0]
		second := ask(tools[1])
		two := waiting(2)
		if two[0] != one {
			t.Fatalf("the list %v does not start with the older %v", two, one)
		}
		answer := func(id, decision string) {
			t.Helper()
			if ok, err := hub.AnswerPermission(id, aiwire.PermissionAnswer{Decision: decision}, time.Now()); !ok || err != nil {
				t.Fatalf("answer = %v %v", ok, err)
			}
		}
		answer(two[1].ID, aiwire.PermissionDeny)
		gotAnswer(t, second, `{"decision":"deny"}`)
		if waiting(1)[0] != one || !hub.ParticipantLive()[p].AskingPermission {
			t.Fatal("the other question is gone")
		}
		answer(one.ID, aiwire.PermissionAllow)
		gotAnswer(t, first, `{"decision":"allow"}`)
		if hub.ParticipantLive()[p].AskingPermission {
			t.Fatal("still asking after both answers")
		}
	}
}

// 許可を求めていないツール・知らないセッションの頼みは、待たずに終わる
func TestAPermissionWaitNeedsItsQuestion(t *testing.T) {
	t.Parallel()
	url, _, _, _, _ := permissionWorld(t)
	for _, body := range []string{`{"sessionId":"S1","tool":"A"}`, `{"sessionId":"S9","tool":"A"}`, `{"sessionId":"S1","tool":""}`} {
		if out, _ := call(t, "POST", url+"/"+aiwire.PermissionWaitPath, body, nil); strings.TrimSpace(out) != "{}" {
			t.Fatalf("wait %s = %s", body, out)
		}
	}
}

// 問いの中身は、窓への知らせにも AI に見せる物にも載らず、並びはビジターの窓に届かない。画面 cookie が無ければ読めず、答えられない
func TestPermissionContentStaysWithTheUser(t *testing.T) {
	t.Parallel()
	url, hub, _, ask, waiting := permissionWorld(t)
	told := watchEvents(hub, "permission-asks")
	visitor := hub.JoinVisitor("")
	got := ask("A")
	id := waiting(1)[0].ID
	events := told()
	if len(events) != 1 || !strings.Contains(events[0], id) || strings.Contains(events[0], "secret-folder") {
		t.Fatalf("permission-asks = %v", events)
	}
	for len(visitor.ch) > 0 {
		if e := <-visitor.ch; e.name == "permission-asks" || strings.Contains(string(e.data), "secret-folder") {
			t.Fatalf("a visitor got %s %s", e.name, e.data)
		}
	}
	for _, path := range []string{"/api/ai/view", "/api/ai/workrooms"} {
		if out, _ := call(t, "GET", url+path, "", nil); strings.Contains(out, "secret-folder") || strings.Contains(out, id) {
			t.Fatalf("%s shows the question: %s", path, out)
		}
	}
	noCookie := map[string]string{"Cookie": ""}
	if out, _ := call(t, "GET", url+"/api/permission-asks/"+id, "", noCookie); strings.Contains(out, "secret-folder") {
		t.Fatalf("read without the screen cookie: %s", out)
	}
	call(t, "POST", url+"/api/permission-asks/answer", `{"id":"`+id+`","decision":"allow"}`, noCookie)
	if list := waiting(1); list[0].ID != id {
		t.Fatal("answered without the screen cookie")
	}
	// つながったばかりの窓も、待っている問いを知る
	c := hub.Join("")
	names := []string{}
	for len(c.ch) > 0 {
		e := <-c.ch
		names = append(names, e.name)
		if e.name == "permission-asks" {
			var list []PermissionAsk
			if json.Unmarshal(e.data, &list) != nil || len(list) != 1 || list[0].ID != id {
				t.Fatalf("permission-asks = %s", e.data)
			}
		}
	}
	if !slices.Contains(names, "permission-asks") {
		t.Fatalf("a new window was told only %v", names)
	}
	if ok, err := hub.AnswerPermission(id, aiwire.PermissionAnswer{Decision: aiwire.PermissionDeny}, time.Now()); !ok || err != nil {
		t.Fatal(ok, err)
	}
	gotAnswer(t, got, `{"decision":"deny"}`)
}
