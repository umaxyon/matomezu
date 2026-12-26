package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 同じ書き出しを受け取れるホストと届かないホストへ送る。設定そのものは確定するまで変わらない。
func TestWorkflowMail(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.mu.Unlock()
	const settings = "@matomezu/workflow:workflow"
	const attachment = "@matomezu/workflow:attachment"
	const expected = "[null,null,null,[],[],[],null]"
	missing := strings.Repeat("c", 64)
	perform := func(h *Hub, action string, args any, on *engine.On) {
		t.Helper()
		data, _ := json.Marshal(args)
		p := performOne(action, data, on)
		p.Client = "window-1"
		out, err := h.Perform(p)
		if err != nil || !out.OK {
			t.Fatalf("%s: %+v %v", action, out, err)
		}
	}
	perform(a, "@matomezu/workflow:workflow-send", map[string]any{"id": "common", "expected": expected, "hosts": []string{b.selfHostID(), missing, b.selfHostID()}}, nil)
	waitFor(t, "workflow arrives", func() bool { return len(heldRecords[mailSeen](t, b, mailSubject)) == 1 })
	waitFor(t, "sender learns which host failed", func() bool { return len(heldRecords[mailSeen](t, a, mailSubject)) == 1 })
	for _, m := range heldRecords[struct{ Props struct{ HostId string } }](t, a, mailSubject) {
		if m.Props.HostId != missing {
			t.Fatalf("wrong host: %+v", m)
		}
	}
	for id, m := range heldRecords[mailSeen](t, b, mailSubject) {
		if m.FromHost != a.selfHostID() || len(heldRecords[any](t, b, settings)) != 0 || heldRecords[any](t, b, attachment)[id] == nil {
			t.Fatalf("unexpected received state: %+v", m)
		}
		perform(b, "@matomezu/workflow:workflow-import", map[string]any{"project": "common", "expected": expected, "source": map[string]string{"sender": "alice"}, "mail": id, "keepGit": false}, nil)
		perform(b, "@matomezu/base:mail-remove", map[string]any{}, &engine.On{Record: id})
		if len(heldRecords[any](t, b, attachment)) != 0 || heldRecords[any](t, b, settings)["common"] == nil {
			t.Fatal("deletion must only remove the attachment")
		}
	}
}
