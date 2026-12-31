package server

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/storage"
)

// AI がリフレッシュリクエストを受けさせると、常駐は、話しかけのフックが会話を空にできると名乗った参加者のときだけ行って覚え、
// AI のプログラムの部品が訊いたら matomezu: で始まる文を 1 度だけ渡す。渡した文で始まるターンは、利用者の話に数えない
func TestRefreshRequestIsKeptOnlyForARefreshableAI(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	for _, name := range []string{"x", "y"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	var x, y string
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		switch r["name"] {
		case "x":
			x = id
		case "y":
			y = id
		}
	}
	as := map[string]string{aiwire.ParticipantHeader: a}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+y+`"}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ticket-start = %s", got)
	}
	refresh := `{"action":"@matomezu/base:refresh-request","args":{}}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.Contains(got, "has not told matomezu") || !strings.Contains(got, "go on with the rest") {
		t.Fatalf("refresh-request before the announcement = %s", got)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil); got == "" {
		t.Fatal("talked answered nothing")
	}
	got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as)
	var done struct{ OK bool }
	if json.Unmarshal([]byte(got), &done) != nil || !done.OK {
		t.Fatalf("refresh-request = %s", got)
	}
	var due struct{ Text string }
	out, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil)
	if json.Unmarshal([]byte(out), &due) != nil || !strings.HasPrefix(due.Text, "matomezu: Your conversation was refreshed") || !strings.Contains(due.Text, "(workroom ひよこ)") {
		t.Fatalf("refresh-due = %s", out)
	}
	if !hub.WokenBy(due.Text) {
		t.Fatal("the turn started by the refresh text counts as the user's")
	}
	if again, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil); !strings.Contains(again, `"text":""`) {
		t.Fatalf("refresh-due again = %s", again)
	}
	// 行えたら引継ぎ対象チケットを外す。作業を替えれば、また印が付く
	for _, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
		if _, has := r["handoffTarget"]; has {
			t.Fatalf("the handoff target is left after refresh-request: %v", r)
		}
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+x+`"}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("ticket-start x = %s", got)
	}
	marked := false
	for _, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
		_, has := r["handoffTarget"]
		marked = marked || has
	}
	if !marked {
		t.Fatal("changing the work does not mark the handoff target again")
	}
	// 断られたバルクの頼みは覚えない
	broken := `{"actions":[{"action":"@matomezu/base:refresh-request","args":{}},{"action":"@matomezu/base:page-update","args":{"title":"x"},"on":{"page":"none"}}]}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", broken, as); !strings.Contains(got, `"ok":false`) || !strings.Contains(got, `"at":1`) {
		t.Fatalf("a refused bulk = %s", got)
	}
	if due, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil); !strings.Contains(due, `"text":""`) {
		t.Fatalf("refresh-due after a refused bulk = %s", due)
	}
	// 渡す前に利用者が話しても、その頼みは捨てない（ターンの途中で打った言葉は同じターンに入り、そのターンの終わりに空にする）
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request again = %s", got)
	}
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","prompt":"hello"}`, nil)
	if due, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil); !strings.Contains(due, "matomezu: Your conversation was refreshed") {
		t.Fatalf("refresh-due after the user talked = %s", due)
	}
}

// ターンの終わりのフックが訊く、ターンを終える前にする事: 引継ぎ対象チケットがある間は会話を空にする頼み。頼みを部品が受け取るまでは無し。
// 部品が受け取ったのに、空にしたあとの会話がその文で始まらなければ（元の会話にその文が打たれても）、空にならなかった事を 1 度だけ。始まれば無し。
// 会話を空にできると名乗っていなければ、空にする頼みも空にならなかった事も無い（今の作業を続けるよう促すのは、名乗りに依らない。TestGoOnNudgeIsGivenOncePerWork）
func TestHandoffDueAsksForARefreshUntilTheConversationIsCleared(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	for _, name := range []string{"x", "y", "z", "w"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	ids := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		ids[r["name"].(string)] = id
	}
	as := map[string]string{aiwire.ParticipantHeader: a}
	start := func(name string) {
		t.Helper()
		if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+ids[name]+`"}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("ticket-start %s = %s", name, got)
		}
	}
	text := func(path string) string {
		t.Helper()
		var got struct{ Text string }
		out, _ := call(t, "POST", s.URL+path, `{"sessionId":"SA"}`, nil)
		if json.Unmarshal([]byte(out), &got) != nil {
			t.Fatalf("%s = %s", path, out)
		}
		return got.Text
	}
	start("x")
	start("y")
	// 会話を空にできると名乗る前は、引継ぎ対象チケットがあっても空にする頼みは無い
	if got := text("/api/ai/handoff-due"); strings.Contains(got, "refresh-request") {
		t.Fatalf("handoff-due before the announcement = %q", got)
	}
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	if got := text("/api/ai/handoff-due"); !strings.Contains(got, "@matomezu/base:refresh-request") {
		t.Fatalf("handoff-due with a handoff target = %q", got)
	}
	// 自動判定の断りで止まっている間は頼まず、止まっていなくなればまた頼む
	call(t, "POST", s.URL+"/api/ai/tool-denied", `{"sessionId":"SA","id":"t1","call":{"kind":"tool","text":"{}"}}`, nil)
	call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"SA","event":"turn-ended","lastTools":["t1"]}`, nil)
	if got := text("/api/ai/handoff-due"); got != "" {
		t.Fatalf("handoff-due while stopped by a refusal = %q", got)
	}
	call(t, "POST", s.URL+"/api/tool-denials/dismiss", `{"id":"t1"}`, nil)
	if got := text("/api/ai/handoff-due"); !strings.Contains(got, "@matomezu/base:refresh-request") {
		t.Fatalf("handoff-due after the mark was cleared = %q", got)
	}
	refresh := `{"action":"@matomezu/base:refresh-request","args":{}}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	if got := text("/api/ai/handoff-due"); got != "" {
		t.Fatalf("handoff-due before the part takes the request = %q", got)
	}
	// 部品が受け取ったが、空にしたあとの会話が始まらない: 1 度だけ伝える
	if got := text("/api/ai/refresh-due"); got == "" {
		t.Fatal("refresh-due answered nothing")
	}
	if got := text("/api/ai/handoff-due"); !strings.Contains(got, "could not be cleared") {
		t.Fatalf("handoff-due after the conversation was not cleared = %q", got)
	}
	if got := text("/api/ai/handoff-due"); got != "" {
		t.Fatalf("handoff-due told twice = %q", got)
	}
	// 空にできずに元の会話にその文が打たれた: 1 度だけ伝える
	start("z")
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request 2 = %s", got)
	}
	body, _ := json.Marshal(map[string]any{"sessionId": "SA", "prompt": text("/api/ai/refresh-due")})
	call(t, "POST", s.URL+"/api/ai/talked", string(body), nil)
	if got := text("/api/ai/handoff-due"); !strings.Contains(got, "could not be cleared") {
		t.Fatalf("handoff-due after the text went to the same conversation = %q", got)
	}
	if got := text("/api/ai/handoff-due"); strings.Contains(got, "could not be cleared") {
		t.Fatalf("handoff-due told twice for the same conversation = %q", got)
	}
	// 空にしたあとの会話がその文で始まれば、伝えない
	start("w")
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request 3 = %s", got)
	}
	lent := text("/api/ai/refresh-due")
	body, _ = json.Marshal(map[string]any{"sessionId": "SB", "prompt": lent})
	call(t, "POST", s.URL+"/api/ai/talked", string(body), nil)
	if got := text("/api/ai/handoff-due"); strings.Contains(got, "could not be cleared") || strings.Contains(got, "refresh-request") {
		t.Fatalf("handoff-due after the conversation was cleared = %q", got)
	}
}

// ターンの終わりのフックへの答えが会話を空にする頼みのときは、今の作業を続けるよう促さない（促すのは、頼みを返さないターンで）
func TestTurnEndWithARefreshAskDoesNotNudgeToGoOn(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	var project string
	project = projectOf(t, s.URL)
	for _, name := range []string{"x", "y"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	ids := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		ids[r["name"].(string)] = id
	}
	as := map[string]string{aiwire.ParticipantHeader: a}
	for _, name := range []string{"x", "y"} {
		if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+ids[name]+`"}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("ticket-start %s = %s", name, got)
		}
	}
	due := func() string {
		t.Helper()
		got, err := hub.TurnEndDue("SA")
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	nudge := "You are ending your turn while holding your current work"
	if got := due(); !strings.Contains(got, "@matomezu/base:refresh-request") || strings.Contains(got, nudge) {
		t.Fatalf("turn end with a handoff target = %q", got)
	}
	// 頼みを部品が受け取ったが会話が空にならなかったターンでは頼みを返さず、続けるよう促す
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	if out, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil); strings.Contains(out, `"text":""`) {
		t.Fatalf("refresh-due = %s", out)
	}
	if got := due(); !strings.Contains(got, "could not be cleared") || !strings.Contains(got, nudge) {
		t.Fatalf("turn end after the conversation was not cleared = %q", got)
	}
}

// 前の作業が引継ぎ対象チケットになったら、会話を空にできると名乗った参加者にだけ、作業が替わった常駐メッセージのすぐ後ろで会話を空にする頼みを 1 度渡す
// （自分で替えたら結果の notice、利用者が替えたらキュー）。キューの頼みは、渡す前に空にする頼みを受けていれば捨てる（空にしたあとの会話に届いて二度空にしない）
func TestHandoffIsAskedRightAfterTheWorkChanges(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	b := joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	noticeOf(t, s.URL, a)
	noticeOf(t, s.URL, b)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	var project string
	project = projectOf(t, s.URL)
	for _, name := range []string{"a1", "a2", "a3", "a4", "b1", "b2"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing"}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	ids := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		ids[r["name"].(string)] = id
	}
	start := func(who, name string) string {
		t.Helper()
		got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+ids[name]+`"}}`, map[string]string{aiwire.ParticipantHeader: who})
		if !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("ticket-start %s = %s", name, got)
		}
		return got
	}
	userStarts := func(room, name string) {
		t.Helper()
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-update","args":{"assignees":["`+room+`"],"makeCurrent":true},"on":{"record":"`+ids[name]+`"}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("makeCurrent %s = %d %s", name, code, got)
		}
	}
	asked := `matomezu (from plugin @matomezu/base): \"You left`
	start(a, "a1")
	if got := start(a, "a2"); strings.Count(got, asked) != 1 || !strings.Contains(got, "refresh-request") {
		t.Fatalf("the notice of the AI that changed its work = %s", got)
	} else {
		// 重なった知らせは、どれも頭を行の頭に置く
		var done struct{ Notice string }
		if err := json.Unmarshal([]byte(got), &done); err != nil {
			t.Fatal(err)
		}
		heads := strings.Count(done.Notice, "matomezu (from plugin ")
		if atHead := strings.Count("\n"+done.Notice, "\nmatomezu (from plugin "); heads < 2 || atHead != heads {
			t.Fatalf("%d of %d notices start a line: %q", atHead, heads, done.Notice)
		}
	}
	// 会話を空にできると名乗っていない参加者には渡さない（ターンの終わりのフックも頼まない）
	start(b, "b1")
	if got := start(b, "b2"); strings.Contains(got, asked) {
		t.Fatalf("asked an AI that cannot have its conversation cleared = %s", got)
	}
	// 利用者が替えるとキューに積む。同じ前の作業には 1 度だけ
	userStarts("ひよこ", "a3")
	lines := func() []string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.takeCallLines(a)
	}
	got := strings.Join(lines(), "\n")
	if strings.Count(got, `matomezu (from plugin @matomezu/base): "You left`) != 1 || !strings.Contains(got, "You left T-0002 a2") {
		t.Fatalf("the queue after the user changed the work = %s", got)
	}
	// 空にする頼みを受けたあとは、キューに残った頼みを捨てる
	userStarts("ひよこ", "a4")
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, map[string]string{aiwire.ParticipantHeader: a}); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	if got := strings.Join(lines(), "\n"); strings.Contains(got, "You left") {
		t.Fatalf("a stale handoff was given = %s", got)
	}
}

// AI の perform に actions を並べると、順に行い、結果を並べた順に返す。断られたら何番目かを添えて何も変えない。action と actions を両方渡すと断る
func TestAIPerformsActionsInABulk(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}
	add := func(title string) string {
		return `{"action":"@matomezu/base:worker-page-add","args":{"type":"@matomezu/markdown:markdown","title":"` + title + `"}}`
	}
	got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"actions":[`+add("one")+`,`+add("two")+`]}`, as)
	var done struct {
		OK      bool
		Results []struct{ Page, Book string }
	}
	if json.Unmarshal([]byte(got), &done) != nil || !done.OK || len(done.Results) != 2 || done.Results[0].Page == done.Results[1].Page {
		t.Fatalf("two worker-page-add = %s", got)
	}
	book := func() string {
		out, _ := call(t, "GET", s.URL+"/api/ai/books/"+done.Results[0].Book, "", as)
		return out
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"actions":[`+add("three")+`,{"action":"@matomezu/base:page-update","args":{"title":"x"},"on":{"page":"none"}}]}`, as); !strings.Contains(got, `"ok":false`) || !strings.Contains(got, `"at":1`) {
		t.Fatalf("a refused bulk = %s", got)
	}
	if b := book(); !strings.Contains(b, `"two"`) || strings.Contains(b, `"three"`) {
		t.Fatalf("book after a refused bulk = %s", b)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:page-update","actions":[`+add("four")+`]}`, as); !strings.Contains(got, `"reason":"bad-args"`) {
		t.Fatalf("action and actions = %s", got)
	}
}

// AI の呼び出しの答えの見出しには、呼び出しのあとの作業名が載る（作業を替えた perform の答えには、替えたあとの名前）
func TestAICallsCarryTheWorkTitle(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}
	titleOf := func(h http.Header) string {
		v, _ := url.QueryUnescape(h.Get(aiwire.WorkTitleHeader))
		return v
	}
	_, h := call(t, "GET", s.URL+"/api/ai/books", "", as)
	if got := titleOf(h); !strings.HasPrefix(got, "ひよこ") {
		t.Fatalf("work title before = %q", got)
	}
	var project string
	project = projectOf(t, s.URL)
	_, h = call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"xyz","lane":"Doing","assignees":["ひよこ"]}}`, as)
	if got := titleOf(h); !strings.Contains(got, "xyz") {
		t.Fatalf("work title after ticket-add = %q", got)
	}
}

// リフレッシュリクエストの覚え（部品に渡す前の文と、渡した文）は、常駐を起動し直すと消える
func TestRefreshRequestIsForgottenOnRestart(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	as := map[string]string{aiwire.ParticipantHeader: a}
	refresh := `{"action":"@matomezu/base:refresh-request","args":{}}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	if n := hub.participantNotes[a]; n.RefreshDue.Mode == "" {
		t.Fatalf("before the restart = %+v", n)
	}
	s, hub = joinWorld(t, store)
	if n := hub.participantNotes[a]; n.RefreshDue.Mode != "" {
		t.Fatalf("due after the restart = %+v", n)
	}
	if due, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil); !strings.Contains(due, `"text":""`) {
		t.Fatalf("refresh-due after the restart = %s", due)
	}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request after the restart = %s", got)
	}
	if due, _ := call(t, "POST", s.URL+"/api/ai/refresh-due", `{"sessionId":"SA"}`, nil); !strings.Contains(due, "matomezu: Your conversation was refreshed") {
		t.Fatalf("refresh-due = %s", due)
	}
	if n := hub.participantNotes[a]; n.RefreshLent == (refreshLent{}) {
		t.Fatalf("lent before the restart = %+v", n)
	}
	_, hub = joinWorld(t, store)
	if n := hub.participantNotes[a]; n.RefreshLent != (refreshLent{}) {
		t.Fatalf("lent after the restart = %+v", n)
	}
}

// 会話のコンパクトのリフレッシュリクエスト: 名乗った部品の参加者からだけ受け、引継ぎ対象チケットは外さない。部品には打つ文なしで渡し、
// 部品がコンパクトされたと知らせれば済んだと見て参加を伝える文を返す。知らせが来ないまま次のターンが終われば、コンパクトできなかった事を 1 度だけ伝える。
// 同じ会話に何かが打たれても、会話のクリアと違い、できなかったとは見ない
func TestCompactRefreshRequest(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	var project string
	project = projectOf(t, s.URL)
	for _, name := range []string{"x", "y"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	as := map[string]string{aiwire.ParticipantHeader: a}
	for id := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+id+`"}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("ticket-start = %s", got)
		}
	}
	due := func(path, body string) (mode, text string) {
		t.Helper()
		var got struct{ Mode, Text string }
		out, _ := call(t, "POST", s.URL+path, body, nil)
		if json.Unmarshal([]byte(out), &got) != nil {
			t.Fatalf("%s = %s", path, out)
		}
		return got.Mode, got.Text
	}
	compact := `{"action":"@matomezu/base:refresh-request","args":{"mode":"compact"}}`
	// 会話のクリアだけを名乗った古い部品の参加者からは受けない
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", compact, as); !strings.Contains(got, "can have its conversation compacted") {
		t.Fatalf("compact before the announcement = %s", got)
	}
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshModes":["clear","compact"]}`, nil)
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", compact, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("compact = %s", got)
	}
	handoff := func() bool {
		for _, r := range recordsOf(t, s.URL, "@matomezu/base:workroom") {
			if _, has := r["handoffTarget"]; has {
				return true
			}
		}
		return false
	}
	if !handoff() {
		t.Fatal("compacting cleared the handoff target")
	}
	if mode, text := due("/api/ai/refresh-due", `{"sessionId":"SA"}`); mode != "compact" || text != "" {
		t.Fatalf("refresh-due = %q %q", mode, text)
	}
	// 同じ会話に話しかけても、できなかったとは見ない。知らせが来ないまま次のターンが終われば 1 度だけ伝える
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","prompt":"hello"}`, nil)
	if _, got := due("/api/ai/handoff-due", `{"sessionId":"SA"}`); !strings.Contains(got, "could not be compacted") {
		t.Fatalf("handoff-due without the compacted notice = %q", got)
	}
	if _, got := due("/api/ai/handoff-due", `{"sessionId":"SA"}`); strings.Contains(got, "could not be compacted") {
		t.Fatalf("handoff-due told twice = %q", got)
	}
	// 部品が知らせれば済んだと見て、参加を伝える文を返す
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", compact, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("compact 2 = %s", got)
	}
	due("/api/ai/refresh-due", `{"sessionId":"SA"}`)
	if _, text := due("/api/ai/compacted", `{"sessionId":"SA"}`); !strings.HasPrefix(text, compactedText) || !strings.Contains(text, "Workroom name: ひよこ") {
		t.Fatalf("compacted = %q", text)
	}
	if _, got := due("/api/ai/handoff-due", `{"sessionId":"SA"}`); strings.Contains(got, "could not be compacted") {
		t.Fatalf("handoff-due after the compaction = %q", got)
	}
	// AI のプログラムが自分でした会話のコンパクトにも返す。結んだ参加者が無ければ空
	if _, text := due("/api/ai/compacted", `{"sessionId":"SA"}`); !strings.HasPrefix(text, compactedText) {
		t.Fatalf("compacted by the AI program = %q", text)
	}
	if _, text := due("/api/ai/compacted", `{"sessionId":"SX"}`); text != "" {
		t.Fatalf("compacted of another session = %q", text)
	}
}

// watch（起こす知らせの通り道）が refresh=clear を名乗ると、リフレッシュリクエストが通り、
// refresh-ready で event: refresh が 1 度だけ流れ、新会話の talked（prompt 一致・同一ホスト）で
// 参加と WakeSession が競合なく移る（旧会話は未参加になり departure.go とも衝突しない）
func TestWatchRefreshFlowAndRebind(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	// join 時にセッション id を運ぶ AI（デスクトップ版 Antigravity と同じ boundByJoin）
	a := joinedWithSession(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}
	refresh := `{"action":"@matomezu/base:refresh-request","args":{}}`

	// watch がつながる前は refresh-request が断られる
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.Contains(got, "has not told matomezu") {
		t.Fatalf("before watch = %s", got)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, s.URL+"/api/ai/watch?host=100&refresh=clear", nil)
	req.Header.Set("Authorization", "Bearer secret")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	type sseEvent struct{ name, data string }
	events := make(chan sseEvent, 16)
	go func() {
		scan := bufio.NewScanner(resp.Body)
		name := ""
		for scan.Scan() {
			line := scan.Text()
			switch {
			case strings.HasPrefix(line, "event: "):
				name = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				events <- sseEvent{name: name, data: strings.TrimPrefix(line, "data: ")}
			case line == "":
				name = ""
			}
		}
		close(events)
	}()

	// watch がつながれば liveLocked に clear が出る
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		hub.mu.Lock()
		modes := hub.liveLocked(a).RefreshModes
		hub.mu.Unlock()
		if slices.Equal(modes, []string{aiwire.RefreshClear}) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	hub.mu.Lock()
	if modes := hub.liveLocked(a).RefreshModes; !slices.Equal(modes, []string{aiwire.RefreshClear}) {
		hub.mu.Unlock()
		t.Fatalf("RefreshModes = %v, want [clear]", modes)
	}
	hub.mu.Unlock()

	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	// クリア準備中に通常 wake を積んでも旧会話へ先走りしない
	if got, _ := call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil); got != "{}" {
		t.Fatalf("refresh-ready = %s", got)
	}
	var gotRefresh aiwire.WatchRefresh
	select {
	case ev := <-events:
		if ev.name != "refresh" {
			t.Fatalf("first event = %+v, want refresh", ev)
		}
		if err := json.Unmarshal([]byte(ev.data), &gotRefresh); err != nil {
			t.Fatalf("unmarshal refresh: %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for event: refresh")
	}
	if gotRefresh.Session != "SA" || gotRefresh.Mode != aiwire.RefreshClear || !strings.Contains(gotRefresh.Text, "(workroom ひよこ)") {
		t.Fatalf("refresh = %+v", gotRefresh)
	}

	// 新会話立ち上げ待ち中に通常 wake を積む（旧会話へは流れず、移動後に新会話へ流れる）
	hub.mu.Lock()
	hub.enqueueWake(wakeItem{participant: a, kind: wakeHost, line: "matomezu: after clear"})
	hub.mu.Unlock()
	select {
	case ev := <-events:
		t.Fatalf("ordinary wake should be held while clear is in flight, got %+v", ev)
	case <-time.After(100 * time.Millisecond):
	}

	// 新会話 SB の 1 ターン目 PreInvocation（prompt が貸した文と一致・同一ホスト）で競合なく引き継ぐ
	talkBody, _ := json.Marshal(map[string]any{"sessionId": "SB", "host": "100", "prompt": gotRefresh.Text})
	talkOut, _ := call(t, "POST", s.URL+"/api/ai/talked", string(talkBody), nil)
	var talked aiwire.SessionTalk
	if err := json.Unmarshal([]byte(talkOut), &talked); err != nil {
		t.Fatalf("talked unmarshal: %v (%s)", err, talkOut)
	}
	if !strings.Contains(talked.ForAI, carriedText) || !strings.Contains(talked.ForAI, "Workroom name: ひよこ") || !strings.Contains(talked.ForAI, aiwire.WokenText) {
		t.Fatalf("talked.ForAI = %q", talked.ForAI)
	}

	// SessionID・WakeSession とも SB に移り、旧会話 SA は sessionSittingHeld にも残らず CallParticipant でも弾かれる
	hub.mu.Lock()
	n := hub.participantNotes[a]
	stillHoldingOld := hub.sessionSittingHeld("SA")
	hub.mu.Unlock()
	if n.SessionID != "SB" || n.WakeSession != "SB" || n.RefreshLent.lent() {
		t.Fatalf("participantNote after move = %+v", n)
	}
	if stillHoldingOld {
		t.Fatal("old session SA is still held in sessionSittingHeld (departure.go collision)")
	}
	if got := hub.CallParticipant(a, "SA"); got != "" {
		t.Fatalf("old session SA still resolved participant %q", got)
	}
	if got := hub.ConversationParticipant("SA", aiProgram{Host: "100"}); got != "" {
		t.Fatalf("ConversationParticipant(SA) = %q, want empty", got)
	}
	if got := hub.ConversationParticipant("SB", aiProgram{Host: "100"}); got != a {
		t.Fatalf("ConversationParticipant(SB) = %q, want %q", got, a)
	}

	// 保留していた通常 wake が新会話 SB 宛てで届く
	select {
	case ev := <-events:
		if ev.name != "wake" {
			t.Fatalf("event after move = %+v, want wake", ev)
		}
		var w aiwire.WakeOut
		_ = json.Unmarshal([]byte(ev.data), &w)
		if w.Session != "SB" || !strings.Contains(w.Text, "after clear") {
			t.Fatalf("wake after move = %+v", w)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for wake on new session SB")
	}
}

// watch 側のリフレッシュ失敗を refresh-ack で受けると、RefreshLent を消して元の会話へ失敗 wake を 1 度送り、
// 次のターン終了で二重通知や HandoffDue ループを起こさない。また watch 切断中でも RefreshLent 失敗は TurnEndDue で握り潰さない
func TestWatchRefreshAckFailureAndDisconnectSafety(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedWithSession(t, s.URL, "LA", "200", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	project := projectOf(t, s.URL)
	for _, name := range []string{"x", "y"} {
		if code, got := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"`+name+`","lane":"Doing","assignees":["ひよこ"]}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
			t.Fatalf("ticket-add %s = %d %s", name, code, got)
		}
	}
	ids := map[string]string{}
	for id, r := range recordsOf(t, s.URL, "@matomezu/taskboard:ticket") {
		ids[r["name"].(string)] = id
	}
	as := map[string]string{aiwire.ParticipantHeader: a}
	call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+ids["x"]+`"}}`, as)
	call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/taskboard:ticket-start","args":{},"on":{"record":"`+ids["y"]+`"}}`, as)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, s.URL+"/api/ai/watch?host=200&refresh=clear", nil)
	req.Header.Set("Authorization", "Bearer secret")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	type sseEvent struct{ name, data string }
	events := make(chan sseEvent, 16)
	go func() {
		scan := bufio.NewScanner(resp.Body)
		name := ""
		for scan.Scan() {
			line := scan.Text()
			switch {
			case strings.HasPrefix(line, "event: "):
				name = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				events <- sseEvent{name: name, data: strings.TrimPrefix(line, "data: ")}
			case line == "":
				name = ""
			}
		}
		close(events)
	}()

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		hub.mu.Lock()
		ok := slices.Contains(hub.liveLocked(a).RefreshModes, aiwire.RefreshClear)
		hub.mu.Unlock()
		if ok {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil)

	// event: refresh を待つ（先に手元の handoff wake が来ていれば飛ばす）
	gotRefresh := false
	for !gotRefresh {
		select {
		case ev := <-events:
			if ev.name == "refresh" {
				gotRefresh = true
			}
		case <-time.After(3 * time.Second):
			t.Fatal("timed out waiting for event: refresh")
		}
	}

	// refresh-ack (failed) を送る → 旧会話へ失敗 wake が 1 度届く
	if got, _ := call(t, "POST", s.URL+"/"+aiwire.RefreshAckPath, `{"session":"SA","mode":"clear","result":"failed"}`, nil); got != "{}" {
		t.Fatalf("refresh-ack = %s", got)
	}
	select {
	case ev := <-events:
		if ev.name != "wake" || !strings.Contains(ev.data, "could not be cleared") {
			t.Fatalf("failure wake = %+v", ev)
		}
		var out aiwire.WakeOut
		if err := json.Unmarshal([]byte(ev.data), &out); err != nil {
			t.Fatal(err)
		}
		hub.AckWake(out.Line, out.ID, aiwire.WakeDelivered, time.Now())
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for failure wake")
	}

	// RefreshLent は消えており、handoffTarget も refresh-request で外れているため、handoff-due は空（ループしない）
	var due struct{ Text string }
	out, _ := call(t, "POST", s.URL+"/api/ai/handoff-due", `{"sessionId":"SA"}`, nil)
	_ = json.Unmarshal([]byte(out), &due)
	if strings.Contains(due.Text, "could not be cleared") || strings.Contains(due.Text, "refresh-request") {
		t.Fatalf("handoff-due after failure ack should not loop, got %q", due.Text)
	}

	// watch が切断されても RefreshLent の失敗通知は TurnEndDue で握り潰さない
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request 2 = %s", got)
	}
	call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil)
	gotRefresh = false
	for !gotRefresh {
		select {
		case ev := <-events:
			if ev.name == "refresh" {
				gotRefresh = true
			}
		case <-time.After(3 * time.Second):
			t.Fatal("timed out waiting for second event: refresh")
		}
	}
	cancel()
	resp.Body.Close()
	deadline = time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		hub.mu.Lock()
		empty := len(hub.liveLocked(a).RefreshModes) == 0
		hub.mu.Unlock()
		if empty {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	// 次のターンを待たず、つなぎ直した通り道に通常の知らせが届く
	again, stop := openWatch(t, s.URL, "host=200&refresh=clear")
	defer stop()
	hub.mu.Lock()
	hub.enqueueWake(wakeItem{participant: a, kind: wakeHost, line: "matomezu: after disconnect"})
	hub.mu.Unlock()
	select {
	case ev := <-again:
		if ev.name != "wake" || !strings.Contains(ev.data, "after disconnect") {
			t.Fatalf("wake after disconnect = %+v", ev)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no wake after disconnect")
	}
	out2, _ := call(t, "POST", s.URL+"/api/ai/handoff-due", `{"sessionId":"SA"}`, nil)
	due.Text = ""
	_ = json.Unmarshal([]byte(out2), &due)
	if !strings.Contains(due.Text, "could not be cleared") {
		t.Fatalf("TurnEndDue swallowed failure after watch disconnect: %q", due.Text)
	}
}

// sseEvent は、起こす知らせの通り道に流れた 1 件
type sseEvent struct{ name, data string }

// openWatch は、常駐 url の起こす知らせの通り道（問い合わせ query）につなぎ、流れる物と、切る関数を返す
func openWatch(t *testing.T, url, query string) (<-chan sseEvent, context.CancelFunc) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url+"/api/ai/watch?"+query, nil)
	req.Header.Set("Authorization", "Bearer secret")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		cancel()
		t.Fatal(err)
	}
	cleanup(t, func() {
		cancel()
		_ = resp.Body.Close()
	})
	events := make(chan sseEvent, 32)
	go func() {
		scan := bufio.NewScanner(resp.Body)
		name := ""
		for scan.Scan() {
			line := scan.Text()
			if v, ok := strings.CutPrefix(line, "event: "); ok {
				name = v
			} else if v, ok := strings.CutPrefix(line, "data: "); ok {
				events <- sseEvent{name, v}
			}
		}
		close(events)
	}()
	return events, cancel
}

// クリアしても同じ会話のままと名乗った通り道（clearIn=same）では、頼んだ文が同じ会話に来たら済んだと見て、参加を伝える文を渡し直し、
// 止めていた知らせを流す。名乗らない通り道では、同じ会話に来た文は、空にならなかったと見る
func TestWatchClearInTheSameConversation(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	next := func(events <-chan sseEvent, name string) string {
		t.Helper()
		select {
		case ev := <-events:
			if ev.name != name {
				t.Fatalf("event = %+v, want %s", ev, name)
			}
			return ev.data
		case <-time.After(3 * time.Second):
			t.Fatalf("timed out waiting for %s", name)
		}
		return ""
	}
	// clear は、クリアを頼み、渡した文がその会話に来るところまで進め、そのターンの始まりに渡した文を返す
	clear := func(participant, session string, events <-chan sseEvent) string {
		t.Helper()
		as := map[string]string{aiwire.ParticipantHeader: participant}
		got := ""
		for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
			if got, _ = call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, as); strings.HasPrefix(got, `{"ok":true`) {
				break
			}
		}
		if !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("refresh-request = %s", got)
		}
		call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"`+session+`"}`, nil)
		var asked aiwire.WatchRefresh
		if err := json.Unmarshal([]byte(next(events, "refresh")), &asked); err != nil || asked.Mode != aiwire.RefreshClear || asked.Session != session {
			t.Fatalf("refresh = %+v (%v)", asked, err)
		}
		hub.mu.Lock()
		hub.enqueueWake(wakeItem{participant: participant, kind: wakeHost, line: "held while clearing"})
		hub.signalWakes(participant)
		hub.mu.Unlock()
		select {
		case ev := <-events:
			t.Fatalf("event while clearing = %+v", ev)
		case <-time.After(100 * time.Millisecond):
		}
		body, _ := json.Marshal(map[string]any{"sessionId": session, "prompt": asked.Text})
		out, _ := call(t, "POST", s.URL+"/api/ai/talked", string(body), nil)
		var talked aiwire.SessionTalk
		if err := json.Unmarshal([]byte(out), &talked); err != nil {
			t.Fatalf("talked = %s (%v)", out, err)
		}
		return talked.ForAI
	}
	turnEnd := func(session string) string {
		out, _ := call(t, "POST", s.URL+"/api/ai/handoff-due", `{"sessionId":"`+session+`"}`, nil)
		return out
	}

	a := joinedWithSession(t, s.URL, "LA", "300", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	events, _ := openWatch(t, s.URL, "session=SA&refresh=clear&clearIn=same")
	for i := range 2 { // 済んだあと、もう一度頼める
		call(t, "POST", s.URL+"/api/ai/context-use", `{"sessionId":"SA","contextUse":{"used":90000,"aiScale":100000}}`, nil)
		hub.mu.Lock()
		known := hub.participantNotes[a].ContextUse != noContextUse
		hub.mu.Unlock()
		if !known {
			t.Fatal("the amount of context was not kept before the clear")
		}
		if text := clear(a, "SA", events); !strings.Contains(text, carriedText) || !strings.Contains(text, "Workroom name: ひよこ") {
			t.Fatalf("clear %d: told %q", i, text)
		}
		if data := next(events, "wake"); !strings.Contains(data, "held while clearing") {
			t.Fatalf("clear %d: wake = %s", i, data)
		} else {
			var out aiwire.WakeOut
			_ = json.Unmarshal([]byte(data), &out)
			hub.AckWake(out.Line, out.ID, aiwire.WakeDelivered, time.Now())
		}
		hub.mu.Lock()
		n := hub.participantNotes[a]
		hub.mu.Unlock()
		if n.SessionID != "SA" || n.RefreshLent.lent() || n.ContextUse != noContextUse {
			t.Fatalf("clear %d: note = %+v", i, n)
		}
		if out := turnEnd("SA"); strings.Contains(out, "could not be cleared") {
			t.Fatalf("clear %d: turn end = %s", i, out)
		}
	}

	// ほかの文が先に来たのでやめたら、何も伝えず、次のターンの終わりに同じ頼みをもう一度渡す
	call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, map[string]string{aiwire.ParticipantHeader: a})
	ready := func() string {
		call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil)
		return next(events, "refresh")
	}
	first := ready()
	if got, _ := call(t, "POST", s.URL+"/"+aiwire.RefreshAckPath, `{"session":"SA","mode":"clear","result":"overtaken"}`, nil); got != "{}" {
		t.Fatalf("refresh-ack = %s", got)
	}
	select {
	case ev := <-events:
		t.Fatalf("event before the next turn ends = %+v", ev)
	case <-time.After(100 * time.Millisecond):
	}
	if out := turnEnd("SA"); strings.Contains(out, "could not be cleared") {
		t.Fatalf("turn end after the clear was overtaken = %s", out)
	}
	if again := ready(); again != first {
		t.Fatalf("asked again = %s, want %s", again, first)
	}
	// 報告が、先に来た文のターンの終わりより遅れても、失敗と伝えず、報告が来たらすぐもう一度渡す。次のターンが始まっていれば、その終わりを待つ
	overtaken := func() {
		if err := hub.AckWatchRefresh("SA", aiwire.RefreshClear, aiwire.RefreshOvertaken); err != nil {
			t.Fatal(err)
		}
	}
	for _, talksOn := range []bool{false, true} {
		if out := turnEnd("SA"); strings.Contains(out, "could not be cleared") {
			t.Fatalf("turn end before the report = %s", out)
		}
		call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil)
		if talksOn {
			call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","prompt":"one more thing"}`, nil)
		}
		overtaken()
		if talksOn {
			select {
			case ev := <-events:
				t.Fatalf("event during the next turn = %+v", ev)
			case <-time.After(100 * time.Millisecond):
			}
			call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil)
		}
		if again := next(events, "refresh"); again != first {
			t.Fatalf("asked again after a late report = %s, want %s", again, first)
		}
	}
	var asked aiwire.WatchRefresh
	_ = json.Unmarshal([]byte(first), &asked)
	if err := hub.RefreshStarted("SA", asked.Text); err != nil {
		t.Fatal(err)
	}

	for range 2 { // 済んだと見たあとで、空にならなかったと報告されたら、1 度だけ伝える
		if err := hub.AckWatchRefresh("SA", aiwire.RefreshClear, ""); err != nil {
			t.Fatal(err)
		}
	}
	if data := next(events, "wake"); !strings.Contains(data, "could not be cleared") {
		t.Fatalf("wake after the late failure = %s", data)
	}
	select {
	case ev := <-events:
		t.Fatalf("told the late failure again = %+v", ev)
	case <-time.After(100 * time.Millisecond):
	}

	b := joinedWithSession(t, s.URL, "LB", "400", "SB", "すずめ")
	noticeOf(t, s.URL, b)
	others, _ := openWatch(t, s.URL, "session=SB&refresh=clear")
	if text := clear(b, "SB", others); strings.Contains(text, carriedText) {
		t.Fatalf("told again without the clear: %q", text)
	}
	if out := turnEnd("SB"); !strings.Contains(out, "could not be cleared") {
		t.Fatalf("turn end after the clear failed = %s", out)
	}
}

// watch が会話のコンパクトを受けると、済むか失敗するまで、起こす知らせもターンの終わりの「できなかった」も出さない。
// 済めば待たせた知らせを流し、失敗すればコンパクトの文を 1 度だけ流す
func TestWatchCompact(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedWithSession(t, s.URL, "LA", "200", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	as := map[string]string{aiwire.ParticipantHeader: a}

	events, cancel := openWatch(t, s.URL, "host=200&refresh=clear,compact")
	next := func(name, has string) {
		t.Helper()
		for {
			select {
			case ev := <-events:
				if ev.name == name && strings.Contains(ev.data, has) {
					var out aiwire.WakeOut
					if name == "wake" && json.Unmarshal([]byte(ev.data), &out) == nil {
						hub.AckWake(out.Line, out.ID, aiwire.WakeDelivered, time.Now())
					}
					return
				}
				if ev.name == "wake" {
					t.Fatalf("wake %s while waiting for %s %q", ev.data, name, has)
				}
			case <-time.After(3 * time.Second):
				t.Fatalf("timed out waiting for %s %q", name, has)
			}
		}
	}
	turnEnd := func() string {
		out, _ := call(t, "POST", s.URL+"/api/ai/handoff-due", `{"sessionId":"SA"}`, nil)
		return out
	}
	start := func() {
		t.Helper()
		deadline := time.Now().Add(3 * time.Second)
		got := ""
		for time.Now().Before(deadline) {
			if got, _ = call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{"mode":"compact"}}`, as); strings.HasPrefix(got, `{"ok":true`) {
				break
			}
			time.Sleep(10 * time.Millisecond)
		}
		if !strings.HasPrefix(got, `{"ok":true`) {
			t.Fatalf("refresh-request = %s", got)
		}
		call(t, "POST", s.URL+"/"+aiwire.RefreshReadyPath, `{"sessionId":"SA"}`, nil)
		next("refresh", `"mode":"compact"`)
	}
	held := func() bool {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.refreshingOnWatchLocked(a)
	}

	start()
	if out := turnEnd(); strings.Contains(out, "could not be compacted") {
		t.Fatalf("turn end while compacting = %s", out)
	}
	if !held() {
		t.Fatal("wakes are not held while compacting")
	}
	hub.mu.Lock()
	hub.enqueueWake(wakeItem{participant: a, kind: wakeMessage, line: "held while compacting"})
	hub.signalWakes(a)
	hub.mu.Unlock()
	select {
	case ev := <-events:
		if ev.name == "wake" {
			t.Fatalf("wake while compacting = %+v", ev)
		}
	case <-time.After(200 * time.Millisecond):
	}
	call(t, "POST", s.URL+"/api/ai/compacted", `{"sessionId":"SA"}`, nil)
	next("wake", "held while compacting")
	if out := turnEnd(); strings.Contains(out, "could not be compacted") {
		t.Fatalf("turn end after the compaction = %s", out)
	}

	start()
	call(t, "POST", s.URL+"/"+aiwire.RefreshAckPath, `{"session":"SA","mode":"compact","result":"failed"}`, nil)
	next("wake", "could not be compacted")
	if held() {
		t.Fatal("wakes are held after the failure")
	}

	// これから始まる知らせでは済んだと見ず、切り詰めの知らせが届く
	start()
	call(t, "POST", s.URL+"/api/ai/compacted", `{"sessionId":"SA","phase":"starting"}`, nil)
	if !held() {
		t.Fatal("wakes are not held after the compaction started")
	}
	call(t, "POST", s.URL+"/"+aiwire.RefreshAckPath, `{"session":"SA","mode":"compact","result":"shortened"}`, nil)
	next("wake", "cut it short")
	if held() {
		t.Fatal("wakes are held after the conversation was cut short")
	}

	// 通り道が切れたら待たせず、済んだと分からないまま終わったターンの終わりに伝える
	start()
	cancel()
	deadline := time.Now().Add(3 * time.Second)
	for held() && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if out := turnEnd(); !strings.Contains(out, "could not be compacted") {
		t.Fatalf("turn end after the watch is gone = %s", out)
	}
}

// notesRefusing は、fail の間、参加者の記録の書き込み（PutParticipantNotes）を断る置き場所
type notesRefusing struct {
	storage.Storage
	fail bool
}

func (s *notesRefusing) PutParticipantNotes(user string, body json.RawMessage) error {
	if s.fail {
		return errors.New("refused")
	}
	return s.Storage.PutParticipantNotes(user, body)
}

// 記録を書けないとき、NoteRefreshModes は名乗りを覚えず、同じ名乗りがまた来たら書く
func TestNoteRefreshModesIsWrittenAgainWhenNotesCouldNotBeWritten(t *testing.T) {
	t.Parallel()
	store := &notesRefusing{Storage: joinStore(t)}
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	modes := func() []string {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		return hub.participantNotes[a].RefreshModes
	}
	before := modes()
	told := []string{aiwire.RefreshClear, aiwire.RefreshCompact}
	store.fail = true
	if err := hub.NoteRefreshModes("SA", told); err == nil {
		t.Fatal("no error when the notes cannot be written")
	}
	if got := modes(); !slices.Equal(got, before) {
		t.Fatalf("modes after the failed write = %v, want %v", got, before)
	}
	store.fail = false
	if err := hub.NoteRefreshModes("SA", told); err != nil {
		t.Fatal(err)
	}
	body, err := store.ParticipantNotes(user)
	if err != nil || !strings.Contains(string(body), `"`+aiwire.RefreshCompact+`"`) {
		t.Fatalf("written notes = %s, %v", body, err)
	}
}

// 記録を書けないとき、うまくいかなかった知らせは失われない: ターンの終わりのフックには次に渡し、watch 側の報告では知らせを送る
func TestTheRefreshFailureIsToldEvenWhenNotesCannotBeWritten(t *testing.T) {
	t.Parallel()
	store := &notesRefusing{Storage: joinStore(t)}
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	lend := func() {
		hub.mu.Lock()
		defer hub.mu.Unlock()
		n := hub.participantNotes[a]
		n.RefreshModes = []string{aiwire.RefreshClear}
		n.RefreshLent = refreshLent{Mode: aiwire.RefreshClear, Text: "x", Session: "SA"}
		hub.participantNotes[a] = n
	}
	lend()
	store.fail = true
	if _, err := hub.TurnEndDue("SA"); err == nil {
		t.Fatal("no error when the notes cannot be written")
	}
	store.fail = false
	if text, err := hub.TurnEndDue("SA"); err != nil || !strings.Contains(text, "could not be cleared") {
		t.Fatalf("the next turn end = %q, %v", text, err)
	}
	lend()
	store.fail = true
	if err := hub.AckWatchRefresh("SA", aiwire.RefreshClear, ""); err != nil {
		t.Fatal(err)
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	for _, it := range hub.wakeQueue[a] {
		if it.kind == wakeRefreshFailed {
			return
		}
	}
	t.Fatal("the failure is not told")
}

// 記録を書けないとき、TakeRefresh は頼みを渡したと覚えず、RefreshDue を残す
func TestTakeRefreshKeepsTheDueWhenNotesCannotBeWritten(t *testing.T) {
	t.Parallel()
	store := &notesRefusing{Storage: joinStore(t)}
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	if got, _ := call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil); got == "" {
		t.Fatal("talked answered nothing")
	}
	as := map[string]string{aiwire.ParticipantHeader: a}
	refresh := `{"action":"@matomezu/base:refresh-request","args":{}}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	hub.mu.Lock()
	due := hub.participantNotes[a].RefreshDue
	lentBefore := len(hub.lentWakes)
	hub.mu.Unlock()
	if due.Mode == "" {
		t.Fatal("the refresh due was not kept")
	}
	store.fail = true
	got, err := hub.TakeRefresh("SA")
	if err == nil {
		t.Fatalf("TakeRefresh = %+v, want an error", got)
	}
	hub.mu.Lock()
	n := hub.participantNotes[a]
	lentAfter := len(hub.lentWakes)
	hub.mu.Unlock()
	if n.RefreshDue.Mode == "" || n.RefreshLent.lent() {
		t.Fatalf("after the failed take = %+v", n)
	}
	if lentAfter != lentBefore {
		t.Fatalf("lent wakes grew from %d to %d", lentBefore, lentAfter)
	}
	end, err := hub.TurnEndDue("SA")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(end, "could not be cleared") {
		t.Fatalf("turn end after the failed take = %q", end)
	}
	store.fail = false
	got, err = hub.TakeRefresh("SA")
	if err != nil || got.Mode == "" {
		t.Fatalf("TakeRefresh after notes can be written = %+v, %v", got, err)
	}
}

// 記録を書けないとき、nextWatchRefresh は頼みを渡したと覚えず、RefreshDue と refreshReady を残す
func TestNextWatchRefreshKeepsTheDueWhenNotesCannotBeWritten(t *testing.T) {
	t.Parallel()
	store := &notesRefusing{Storage: joinStore(t)}
	s, hub := joinWorld(t, store)
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	if got, _ := call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil); got == "" {
		t.Fatal("talked answered nothing")
	}
	line := hub.OpenWakesWith("100", "", "", WakeLimits{Refresh: []string{aiwire.RefreshClear}})
	as := map[string]string{aiwire.ParticipantHeader: a}
	refresh := `{"action":"@matomezu/base:refresh-request","args":{}}`
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", refresh, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatalf("refresh-request = %s", got)
	}
	hub.MarkRefreshReady("SA")
	store.fail = true
	if _, ok := hub.nextWatchRefresh(line); ok {
		t.Fatal("nextWatchRefresh handed the request after notes could not be written")
	}
	hub.mu.Lock()
	n := hub.participantNotes[a]
	ready := hub.refreshReady[a]
	_, compacting := hub.compacting[a]
	hub.mu.Unlock()
	if n.RefreshDue.Mode == "" || n.RefreshLent.lent() || !ready || compacting {
		t.Fatalf("after the failed watch take = %+v ready=%v compacting=%v", n, ready, compacting)
	}
	store.fail = false
	got, ok := hub.nextWatchRefresh(line)
	if !ok || got.Mode == "" {
		t.Fatalf("nextWatchRefresh after notes can be written = %+v, %v", got, ok)
	}
}

func joinedWithSession(t *testing.T, base, link, host, session, workroom string) string {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"ai": "antigravity", "model": "gemini-4-neon", "env": "linux", "link": link, "sessionId": session, "workroom": workroom})
	out, _ := call(t, "POST", base+"/api/ai/join", string(body), map[string]string{aiwire.HostHeader: host, aiwire.HostSessionHeader: session})
	var got struct{ Participant string }
	if json.Unmarshal([]byte(out), &got) != nil || got.Participant == "" {
		t.Fatalf("join %s = %s", link, out)
	}
	if res := acceptIn(t, base, got.Participant, makeRoom(t, base, workroom)); !strings.Contains(res, `"ok":true`) {
		t.Fatalf("accept %s = %s", link, res)
	}
	return got.Participant
}

// フックがクリアを受け取ったときの通り道が複数あれば、最後の 1 本が切れるまで旧会話へ流さない
func TestRefreshFromHookWaitsForAllOriginalLines(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	call(t, "POST", s.URL+"/api/ai/talked", `{"sessionId":"SA","refreshable":true}`, nil)
	open := func() *wakeLine { return hub.OpenWakesWith("100", "", "SA", WakeLimits{}) }
	first, second := open(), open()
	as := map[string]string{aiwire.ParticipantHeader: a}
	if got, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:refresh-request","args":{}}`, as); !strings.HasPrefix(got, `{"ok":true`) {
		t.Fatal(got)
	}
	if due, err := hub.TakeRefresh("SA"); err != nil || due.Mode != aiwire.RefreshClear {
		t.Fatalf("take = %+v, %v", due, err)
	}
	later := open()
	defer hub.CloseWakes(later)
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if !hub.refreshingOnWatchLocked(a) {
		t.Fatal("not waiting during clear")
	}
	hub.closeWakesLocked(first)
	if !hub.refreshingOnWatchLocked(a) {
		t.Fatal("one original line is still connected")
	}
	hub.closeWakesLocked(second)
	if hub.refreshingOnWatchLocked(a) {
		t.Fatal("a later connection cannot keep the clear pending")
	}
}
