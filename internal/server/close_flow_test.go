package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// ワークフローの守り「OK の無いまま AI が完了にするのを止める」を On にすると、常駐でも、AI の ticket-complete は利用者の OK までは断られ、OK のあとは通る。
// OK のあとの完了ではチケット完了郵便が届かない
func TestAICompletesTheTicketOnlyAfterTheUsersOKWhenTheGuardIsOn(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	project := projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/workflow:save","args":{"project":"`+project+`","change":{"kind":"guard","guard":"stopUnaskedClose","on":true}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("workflow save = %d %s", code, got)
	}
	_, added := postPerform(t, s.URL, `{"action":"@matomezu/taskboard:ticket-add","args":{"project":"`+project+`","name":"鳥","lane":"Doing","assignees":["ひよこ"]}}`)
	var ticket struct{ Result struct{ Ticket string } }
	if json.Unmarshal([]byte(added), &ticket) != nil || ticket.Result.Ticket == "" {
		t.Fatalf("ticket-add = %s", added)
	}
	perform := func(step string) string {
		t.Helper()
		got, _ := call(t, "POST", s.URL+"/api/ai/perform", step, map[string]string{aiwire.ParticipantHeader: a})
		return got
	}
	complete := `{"action":"@matomezu/taskboard:ticket-complete","args":{},"on":{"record":"` + ticket.Result.Ticket + `"}}`
	if got := perform(complete); strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-complete before the OK = %s", got)
	}
	opened := perform(`{"action":"@matomezu/base:close-request-open","args":{"title":"済んだ","checked":["テスト"],"unchecked":[]}}`)
	var request struct{ Result struct{ Request string } }
	if json.Unmarshal([]byte(opened), &request) != nil || request.Result.Request == "" {
		t.Fatalf("close-request-open = %s", opened)
	}
	full := ""
	for _, r := range recordsOf(t, s.URL, "@matomezu/base:close-request") {
		if id, _ := r["id"].(string); strings.HasPrefix(id, request.Result.Request) {
			full = id
		}
	}
	if got := windowPerform(t, s.URL, "@matomezu/base:close-request-ok", `{}`, full); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("close-request-ok = %s", got)
	}
	if got := perform(complete); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-complete after the OK = %s", got)
	}
	for _, m := range recordsOf(t, s.URL, "@matomezu/base:mail") {
		if m["mail"] == "@matomezu/taskboard:ticket-completed-mail" {
			t.Fatalf("a ticket completed mail after the OK: %v", m)
		}
	}
}
