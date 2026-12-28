package server

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// recordFor は、役 recorded-calls のレコード record を participant を指して置く（役を名乗るプラグインの代わり）
func recordFor(hub *Hub, record, participant string) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	hub.roles["recorded-calls"] = "test:recorded"
	hub.recordTables["test:recorded"] = map[string]recordEntry{record: {body: json.RawMessage(`{"id":"` + record + `","participant":"` + participant + `"}`), version: 1}}
}

// 役のレコードが在る間だけ、その参加者の MCP 公開ツールの呼び出しを、結末と一緒に記録して窓に知らせる
func TestCallsAreRecordedWhileTheRecordExists(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedID(t, s.URL, joinBody("L1", ""))
	acceptRoom(t, s.URL, id, "すずめ")
	as := func(tool string) map[string]string {
		return map[string]string{aiwire.ParticipantHeader: id, aiwire.ToolHeader: tool}
	}
	call(t, "GET", s.URL+"/api/ai/books", "", as("list_books"))
	if got := hub.RecordedCalls(); len(got) != 0 {
		t.Fatalf("calls without a record = %v", got)
	}

	recordFor(hub, "r1", id)
	told := watchEvents(hub, "recorded-call")
	call(t, "GET", s.URL+"/api/ai/books", "", as("list_books"))
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.ParticipantHeader: id}) // ツールでない呼び出し
	refused, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"actions":[{"action":"@matomezu/base:book-create","args":{"title":"b"}},{"action":"no:such","args":{}}]}`, as("perform"))
	if !strings.Contains(refused, `"ok":false`) {
		t.Fatalf("perform = %s", refused)
	}
	made, _ := call(t, "POST", s.URL+"/api/ai/perform", `{"action":"@matomezu/base:book-create","args":{"title":"b"}}`, as("perform"))
	if !strings.Contains(made, `"ok":true`) {
		t.Fatalf("the body did not reach perform: %s", made)
	}
	call(t, "GET", s.URL+"/api/ai/books/none", "", as("read_book"))
	call(t, "POST", s.URL+"/"+aiwire.RefusedPath, `{"tool":"perform","text":"bad-args: give action"}`, as(""))

	got := hub.RecordedCalls()["r1"]
	if len(got) != 5 {
		t.Fatalf("calls = %+v", got)
	}
	if got[0].Tool != "list_books" || got[0].Outcome != callOK || got[0].Read != "books" {
		t.Errorf("read = %+v", got[0])
	}
	if c := got[1]; c.Outcome != callRefused || c.Reason == "" || c.At == nil || *c.At != 1 || len(c.Actions) != 2 || c.Actions[1].Action != "no:such" {
		t.Errorf("refused bulk = %+v", c)
	}
	if c := got[2]; c.Outcome != callOK || len(c.Actions) != 1 || c.Actions[0].Action != "@matomezu/base:book-create" {
		t.Errorf("performed = %+v", c)
	}
	if c := got[3]; c.Tool != "read_book" || c.Outcome != callRefused {
		t.Errorf("missing book = %+v", c)
	}
	if c := got[4]; c.Tool != "perform" || c.Outcome != callRefused || c.Reason != "bad-args" || c.Detail != "give action" {
		t.Errorf("refused in the MCP = %+v", c)
	}
	if n := len(told()); n != 5 {
		t.Errorf("told %d calls to the window", n)
	}
	call(t, "GET", s.URL+"/api/ai/pages/none/image", "", as("read_image")) // ためずに流す口
	if got := hub.RecordedCalls()["r1"]; len(got) != 6 || got[5].Tool != "read_image" || got[5].Outcome != callRefused {
		t.Errorf("streamed = %+v", got[len(got)-1])
	}
	told()
	if body, _ := call(t, "GET", s.URL+"/api/data", "", nil); !strings.Contains(body, `"recordedCalls":{"r1":[`) {
		t.Error("the window does not read the calls")
	}

	hub.mu.Lock()
	delete(hub.recordTables, "test:recorded")
	hub.mu.Unlock()
	if got := hub.RecordedCalls(); len(got) != 0 {
		t.Fatalf("calls after the record is gone = %v", got)
	}
	if got := told(); len(got) != 1 || got[0] != `{"record":"r1"}` {
		t.Fatalf("told after the record is gone = %v", got)
	}
}

// 通った読む呼び出しは読んだ先だけを、断られた物は引数も残す
func TestPassedReadsKeepOnlyTheTarget(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedID(t, s.URL, joinBody("L1", ""))
	acceptRoom(t, s.URL, id, "すずめ")
	recordFor(hub, "r1", id)
	for _, c := range []struct{ tool, path, outcome, read string }{
		{"search", "search?limit=5&term=secret", callOK, "search"},
		{"read_folder", "folder?folder=library-home", callOK, "folder?folder=library-home"},
		{"list_workrooms", "workrooms?name=secret", callOK, "workrooms"},
		{"read_records", "records?kind=%40matomezu%2Ftaskboard%3Aticket&where.project=secret", callOK, "records?kind=%40matomezu%2Ftaskboard%3Aticket"},
		{"read_records", "records?kind=no%3Asuch&where.name=secret", callRefused, "records?kind=no%3Asuch&where.name=secret"},
	} {
		answer, _ := call(t, "GET", s.URL+"/api/ai/"+c.path, "", map[string]string{aiwire.ParticipantHeader: id, aiwire.ToolHeader: c.tool})
		calls := hub.RecordedCalls()["r1"]
		if got := calls[len(calls)-1]; got.Tool != c.tool || got.Outcome != c.outcome || got.Read != c.read {
			t.Errorf("%s = %+v, want %s %q (answer %.200s)", c.path, got, c.outcome, c.read, answer)
		}
	}
}

func TestReadTarget(t *testing.T) {
	t.Parallel()
	u, err := url.Parse("/api/ai/records?where.name=secret&is.lane=absent&before=r9&limit=5&kind=%40foo%2Fbar%3Aticket&ids=a&ids=b")
	if err != nil {
		t.Fatal(err)
	}
	if got := readTarget(u, true); got != "records?ids=a&ids=b&kind=%40foo%2Fbar%3Aticket" {
		t.Errorf("target = %q", got)
	}
	if got := readTarget(u, false); got != "records?"+u.RawQuery {
		t.Errorf("whole = %q", got)
	}
}

// 記録は上限までで、古い物から消える。ほかの参加者の呼び出しは記録しない
func TestRecordedCallsAreLimited(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	recordFor(hub, "r1", "p1")
	hub.noteCall("p2", recordedCall{Tool: "view", Outcome: callOK}, callExtras{})
	for i := range recordedCallsMax + 3 {
		hub.noteCall("p1", recordedCall{Tool: fmt.Sprint(i), Outcome: callOK}, callExtras{})
	}
	got := hub.RecordedCalls()["r1"]
	if len(got) != recordedCallsMax || got[0].Tool != "3" {
		t.Fatalf("%d calls from %+v", len(got), got[0])
	}
}

// ビジターの窓には、呼び出しの記録を渡さない
func TestVisitorsDoNotGetRecordedCalls(t *testing.T) {
	t.Parallel()
	_, hub := joinWorld(t, joinStore(t))
	if got := hub.VisitorData(map[string]any{"recordedCalls": hub.RecordedCalls()}); got["recordedCalls"] != nil {
		t.Fatalf("visitor data = %v", got)
	}
}

// 答えの結末: 作業机を読む口の断りも、断りとする
func TestOutcomeOfAnAnswer(t *testing.T) {
	t.Parallel()
	for body, want := range map[string]string{
		`{"refused":"not-joined: wait"}`:               callRefused + "/not-joined/wait",
		`{"ok":false,"reason":"no-page","detail":"x"}`: callRefused + "/no-page/x",
		`{"id":"library-home"}`:                        callOK + "//",
		`{"ok":true,"data":"UE5`:                       callOK + "//", // 途中までの画像
	} {
		outcome, reason, detail, _, _ := outcomeOf(200, []byte(body))
		if got := outcome + "/" + reason + "/" + detail; got != want {
			t.Errorf("%s = %s", body, got)
		}
	}
	if outcome, _, _, _, _ := outcomeOf(500, []byte("broken")); outcome != callFailed {
		t.Errorf("500 = %s", outcome)
	}
}
