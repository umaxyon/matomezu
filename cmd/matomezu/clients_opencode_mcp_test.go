package main

import (
	"slices"
	"testing"

	opencodeprogram "github.com/umaxyon/matomezu/clients/opencode/program"
)

// opencode の MCP は、呼び出しの _meta で会話を運び、一番上の会話の id に替える（opencode のサーバーが無ければ、そのまま）
func TestOpencodeMCP(t *testing.T) {
	t.Setenv("XDG_STATE_HOME", t.TempDir())
	c := opencodeMCP(serverFlags{})
	if !c.sessions || !slices.Equal(c.MetaSession, opencodeprogram.MetaSession) || c.rootSession == nil {
		t.Fatalf("%+v", c)
	}
	if got := c.rootSession("ses_1"); got != "ses_1" {
		t.Fatalf("root without a server = %q", got)
	}
}
