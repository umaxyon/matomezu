package server

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// turnDeveloperLog は、利用者が設定で実行ログを入れる・切る
func turnDeveloperLog(t *testing.T, hub *Hub, on bool) {
	t.Helper()
	args := fmt.Sprintf(`{"values":{"@matomezu/base:developer-log":%t}}`, on)
	if out, err := hub.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(args), nil)); err != nil || !out.OK {
		t.Fatalf("settings-set = %+v, %v", out, err)
	}
}

// 入の間だけ、呼び出しをワークルームの名前と一緒に残す。引数は断られたアクションの分だけ。切ると消え、入れ直しても戻らない
func TestDeveloperLogKeepsCallsWhileOn(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedID(t, s.URL, joinBody("L1", ""))
	acceptRoom(t, s.URL, id, "すずめ")
	as := func(tool string) map[string]string {
		return map[string]string{aiwire.ParticipantHeader: id, aiwire.ToolHeader: tool}
	}
	call(t, "GET", s.URL+"/api/ai/books", "", as("list_books"))
	if got := hub.DeveloperLogSince(0, 0); got.On || len(got.Calls) != 0 {
		t.Fatalf("while off = %+v", got)
	}

	turnDeveloperLog(t, hub, true)
	told := watchEvents(hub, "developer-log")
	call(t, "GET", s.URL+"/api/ai/books", "", as("list_books"))
	call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-create","args":{"title":"secret"}}`, as("perform"))
	call(t, "POST", s.URL+"/api/ai/perform", `{"actions":[{"action":"@matomezu/base:book-create","args":{"title":"first"}},{"action":"no:such","args":{"x":"second"}}]}`, as("perform"))
	body, _ := call(t, "GET", s.URL+"/api/developer-log", "", nil)
	var log DeveloperLog
	if err := json.Unmarshal([]byte(body), &log); err != nil {
		t.Fatal(err, body)
	}
	if !log.On || len(log.Calls) != 3 || len(told()) != 3 {
		t.Fatalf("log = %s", body)
	}
	if c := log.Calls[0]; c.Workroom != "すずめ" || c.Outcome != callOK || c.Args != "" {
		t.Errorf("read = %+v", c)
	}
	if strings.Contains(body, "secret") || strings.Contains(body, "first") {
		t.Errorf("arguments of actions that were not refused are kept: %s", body)
	}
	if c := log.Calls[2]; c.Outcome != callRefused || c.Args != "{\n  \"x\": \"second\"\n}" || c.ArgsCut {
		t.Errorf("refused = %+v", c)
	}
	if more := hub.DeveloperLogSince(log.Epoch, log.Calls[1].Seq); len(more.Calls) != 1 {
		t.Errorf("the rest = %+v", more.Calls)
	}

	turnDeveloperLog(t, hub, false)
	turnDeveloperLog(t, hub, true)
	call(t, "GET", s.URL+"/api/ai/books", "", as("list_books"))
	again := hub.DeveloperLogSince(log.Epoch, log.Calls[2].Seq+100)
	if again.Epoch == log.Epoch || len(again.Calls) != 1 {
		t.Errorf("after turning it off and on = %+v", again)
	}
	call(t, "POST", s.URL+"/api/developer-log/clear", `{}`, nil)
	if got := hub.DeveloperLogSince(0, 0); !got.On || len(got.Calls) != 0 {
		t.Errorf("after clearing = %+v", got)
	}
}

// 実行ログと試験の記録は別に持ち、ほかの参加者の呼び出しは試験の記録を押し出さない
func TestDeveloperLogDoesNotPushOutATrial(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	recordFor(hub, "r1", "p1")
	turnDeveloperLog(t, hub, true)
	for i := range recordedCallsMax {
		hub.noteCall("p1", recordedCall{Tool: fmt.Sprint(i), Outcome: callOK}, callExtras{})
	}
	for range developerLogMax {
		hub.noteCall("p2", recordedCall{Tool: "view", Outcome: callOK}, callExtras{})
	}
	if got := hub.RecordedCalls()["r1"]; len(got) != recordedCallsMax || got[0].Tool != "0" {
		t.Errorf("trial = %d calls", len(got))
	}
	got := hub.DeveloperLogSince(0, 0).Calls
	if len(got) != developerLogMax || got[0].Tool != "view" {
		t.Errorf("log = %d calls from %+v", len(got), got[0])
	}
}

// ビジターの窓には、変わった知らせも送らない。窓の warning が変わったときも利用者の窓に知らせる
func TestDeveloperLogIsNotToldToVisitors(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	turnDeveloperLog(t, hub, true)
	visitor := hub.JoinVisitor("k")
	told := watchEvents(hub, "developer-log")
	hub.noteCall("p1", recordedCall{Tool: "view", Outcome: callOK}, callExtras{})
	if ok, err := hub.SetWindowWarnings("w-developer-log", json.RawMessage(`[{"code":"W001","plugin":"@a/b","params":{}}]`)); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if n := len(told()); n != 2 {
		t.Errorf("told %d times", n)
	}
	for len(visitor.ch) > 0 {
		if e := <-visitor.ch; e.name == "developer-log" {
			t.Error("a visitor is told")
		}
	}
	if got := hub.DeveloperLogSince(0, 0).Warnings; !slices.ContainsFunc(got, func(w engine.Warning) bool { return w.Code == "W001" && w.Plugin == "@a/b" }) {
		t.Errorf("warnings = %+v", got)
	}
}

// 引数は上限で切り、止めた認可ステップの id は答えから読む
func TestDeveloperLogArgs(t *testing.T) {
	t.Parallel()
	long := json.RawMessage(`"` + strings.Repeat("あ", developerLogArgsMax) + `"`)
	if args, cut := developerLogArgs([]json.RawMessage{long}, nil); !cut || len([]rune(args)) > developerLogArgsMax+1 {
		t.Errorf("cut = %t, %d", cut, len([]rune(args)))
	}
	if args, _ := developerLogArgs([]json.RawMessage{long, long}, nil); args != "" {
		t.Error("arguments without knowing which action was refused")
	}
	if _, _, _, _, permission := outcomeOf(200, []byte(`{"ok":false,"reason":"no","permission":"@a/b:step"}`)); permission != "@a/b:step" {
		t.Errorf("permission = %q", permission)
	}
}
