package main

import (
	"slices"
	"testing"

	"github.com/umaxyon/matomezu/internal/ptyrun"
)

func TestMuseConversationAndReopen(t *testing.T) {
	for _, session := range []string{"first", "new", "clear"} {
		c := museMCP(session, runPlace{})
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

func TestMuseWatchInRun(t *testing.T) {
	run := runPlace{host: "42", can: []ptyrun.Can{ptyrun.CanWatch}}
	if got := museMCP("s", run); got.WatchArgs != nil {
		t.Error("the MCP starts a second watch inside matomezu run")
	}
	for _, c := range []struct {
		opened, now string
		want        []string
	}{
		{"back", "back", []string{"back"}},
		{"back", "new", nil},
		{"back", "", nil},
		{"", "", nil},
	} {
		if got := museStillOpen(c.opened, c.now); !slices.Equal(got, c.want) {
			t.Errorf("opened %q, now %q: %v", c.opened, c.now, got)
		}
	}
}

func TestMuseJoinIsRefusedOutsideRun(t *testing.T) {
	if museRefuseJoin(true)("s") == nil {
		t.Error("joined where it cannot be woken")
	}
	if museRefuseJoin(false)("s") != nil {
		t.Error("refused where it can be woken")
	}
}
