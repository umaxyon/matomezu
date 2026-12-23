package server

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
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
