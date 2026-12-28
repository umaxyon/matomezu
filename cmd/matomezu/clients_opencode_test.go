package main

import (
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
)

// OpenCode のターンの始まりは、プラグインが引数で渡した事を添える
func TestOpencodePromptTellsWhatThePluginPassed(t *testing.T) {
	c := opencodePromptCmd{Woken: true, Replaces: "OLD", Joined: joinedSplit, WatchFailed: "why"}
	hook, told := c.told(agenthook.Input{SessionID: "S"}, nil)
	if hook.SessionID != "S" || !hook.Woken || told.Replaces != "OLD" || !told.JoinedApart || !strings.Contains(told.WakesStopped, "why") {
		t.Errorf("told: %+v %+v", hook, told)
	}
}
