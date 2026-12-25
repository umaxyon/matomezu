package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// ワークフローの守り「OK の無いまま AI が完了にするのを止める」を On にすると、常駐でも、AI の ticket-complete は利用者の OK までは断られ、OK のあとは通る。
// 取り込みの承認だけの場合は完了時にチケット完了郵便が届く
func TestAICompletesTheTicketOnlyAfterTheUsersOKWhenTheGuardIsOn(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, a)
	project := projectOf(t, s.URL)
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/workflow:workflow-save","args":{"project":"`+project+`","change":{"kind":"scene","scene":"review","review":"before","on":true,"text":null}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
		t.Fatalf("workflow save = %d %s", code, got)
	}
	if code, got := postPerform(t, s.URL, `{"action":"@matomezu/workflow:workflow-save","args":{"project":"`+project+`","change":{"kind":"guard","guard":"stopUnaskedClose","on":true}}}`); code != 200 || !strings.Contains(got, `"ok":true`) {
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
	opened := perform(`{"action":"@matomezu/question:question-ask","args":{"title":"確認","review":{"kind":"process","checked":"足した","result":"通った"},"questions":[{"title":"鳥","question":"取り込む？"}]}}`)
	var sheet, book, page, choice string
	for _, r := range recordsOf(t, s.URL, "@matomezu/base:answer-sheet") {
		if delivery, ok := r["delivery"].(map[string]any); ok {
			sheet, book, page, choice = r["id"].(string), r["book"].(string), delivery["page"].(string), delivery["choice"].(string)
		}
	}
	if sheet == "" {
		t.Fatalf("question-ask = %s", opened)
	}
	if got := windowPerform(t, s.URL, "@matomezu/base:answer-sheet-answer", `{"book":"`+book+`","page":"`+page+`","answer":{"chosen":["`+choice+`"]}}`, sheet); !strings.Contains(got, `"ok":true`) {
		t.Fatal(got)
	}
	if got := perform(complete); strings.Contains(got, `"ok":true`) {
		t.Fatal("accepted an unsubmitted answer")
	}
	if _, got := postPerform(t, s.URL, `{"client":"c1","action":"@matomezu/base:answer-sheet-settle","args":{"sheet":"`+sheet+`","book":"`+book+`","outcome":"submitted"}}`); !strings.Contains(got, `"ok":true`) {
		t.Fatal(got)
	}
	if got := perform(complete); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("ticket-complete after the OK = %s", got)
	}
	for _, m := range recordsOf(t, s.URL, "@matomezu/base:mail") {
		if m["mail"] == "@matomezu/taskboard:ticket-completed-mail" {
			return
		}
	}
	t.Fatal("no completion mail")
}
