package main

import (
	"slices"
	"testing"
)

func TestMuseConversationAndReopen(t *testing.T) {
	for _, session := range []string{"first", "new", "clear"} {
		c := museMCP(session)
		if c.Session != session || !c.sessions || c.SessionEndsWith != "program" || c.rootSession("other") != session {
			t.Fatalf("MCP did not use the conversation supplied at startup: %+v", c)
		}
		if got := c.watchArgs("42", session); !slices.Equal(got, []string{"muse", "watch", "--session", session, "--host", "42"}) {
			t.Fatal(got)
		}
		w := museWatchCmd{Host: "42", Session: session}.watch()
		if w.Host != "42" || w.MaxNotice != 2048 || !w.Opened.endWithHost || !slices.Equal(w.Opened.sessions(), []string{session}) || len(w.Opened.waits) == 0 || w.Opened.waits[0] != 0 {
			t.Fatalf("reopen: %+v", w)
		}
	}
}
