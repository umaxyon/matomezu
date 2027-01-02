package main

import (
	"bytes"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	museprogram "github.com/umaxyon/matomezu/clients/muse/program"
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

func TestMuseInstallPermission(t *testing.T) {
	dir := t.TempDir()
	// 利用者の本物の許可ファイルに触らない
	for _, name := range []string{"XDG_CONFIG_HOME", "HOME", "USERPROFILE"} {
		t.Setenv(name, dir)
	}
	path := filepath.Join(dir, "muse", "approval-policy.json")
	switch got := museprogram.ApprovalPath(); got {
	case path:
	case "":
		t.Skip("Muse Code permissions are not set on this system")
	default:
		t.Fatalf("outside the test folder: %s", got)
	}
	run := func(args ...string) ([]byte, error) {
		switch strings.Join(args, " ") {
		case "--version":
			return []byte("Muse Code 1.5.5 (1.5.5-R11585.1)"), nil
		case "plugins inspect matomezu --json":
			return []byte(`{"valid":true,"plugin":{"id":"matomezu","capabilities":{"mcp_servers":[{"id":"matomezu","transport":"stdio","command":["matomezu","muse","mcp"]}]}}}`), nil
		}
		t.Fatal(args)
		return nil, nil
	}
	for _, tc := range []struct {
		on         bool
		answer     string
		ask, grant bool
	}{
		{false, "y\n", false, false}, {true, "\n", true, false}, {true, "n\n", true, false}, {true, "y\n", true, true}, {true, "y\n", false, true},
	} {
		var out bytes.Buffer
		note := museInstallNote(terminalIO{on: func() bool { return tc.on }, in: strings.NewReader(tc.answer), out: &out}, run)
		if strings.Contains(out.String(), path) != tc.ask || !strings.Contains(note, "plugins approve matomezu") || strings.Contains(note, "Always allow this MCP tool") == tc.grant {
			t.Fatal(tc, out.String(), note)
		}
		_, err := os.Stat(path)
		if (err == nil) != tc.grant {
			t.Fatal(tc, err)
		}
	}
	client, _ := aiClientNamed("muse")
	if client.afterRemove == nil || len(client.afterRemove()) != 1 || len(client.afterRemove()) != 0 {
		t.Fatal("expected one permission removed")
	}
}
