package server

import (
	"strings"
	"testing"
)

// ワークフローの守り「AI に画面を開かせず、郵便で場所を知らせる」は初めから On で、AI の show を mail-instead で断り、郵便で知らせるよう言う
func TestShowIsRefusedWithMailInsteadUntilTheUserTurnsTheGuardOff(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	send(t, "PUT", s.URL+"/api/books-for-test/b1", `{"book":`+drawing+`,"base":0}`, nil)
	auth := writerAI(t, s.URL)
	next(t, listen(t, s.URL))
	send(t, "POST", s.URL+"/api/view", `{"client":"c1","view":`+window+`,"focused":true}`, nil)
	_, got := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1"}`, auth)
	if !strings.Contains(got, `"reason":"mail-instead"`) || !strings.Contains(got, `matomezu (from plugin @matomezu/workflow)`) || !strings.Contains(got, "mail-send") {
		t.Fatalf("show = %s", got)
	}
	showingAI(t, s.URL)
	if _, got := send(t, "POST", s.URL+"/api/ai/show", `{"book":"b1"}`, auth); !strings.Contains(got, `"ok":true`) {
		t.Fatalf("show after the guard is off = %s", got)
	}
}
