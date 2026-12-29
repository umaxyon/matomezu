package program

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

func TestPluginStatus(t *testing.T) {
	for _, tc := range []struct {
		raw, version    string
		enabled, failed bool
	}{
		{`{"plugins":[]}`, "", false, false},
		{`{"plugins":[{"record":{"id":"other","enabled":true}},{"record":{"id":"matomezu","version":"1.2","enabled":false}}]}`, "1.2", false, false},
		{`{"plugins":[{"record":{"id":"matomezu","version":"2","enabled":true}}]}`, "2", true, false},
		{`{}`, "", false, true},
	} {
		v, on, err := PluginStatus([]byte(tc.raw))
		if v != tc.version || on != tc.enabled || (err != nil) != tc.failed {
			t.Errorf("%s: %s %t %v", tc.raw, v, on, err)
		}
	}
}

func TestDeliveryNeedsTargetAdmission(t *testing.T) {
	for _, tc := range []struct {
		reply string
		want  agentio.Result
	}{
		{`{"status":"accepted"}`, agentio.Delivered},
		{`{"status":"target_gone","error_code":"target_not_found"}`, agentio.Absent},
		{`{"status":"unavailable","error_code":"owner_unavailable","receipts":[{"stage":"transport_accepted","disposition":"confirmed"}]}`, agentio.Failed},
		{"", agentio.Failed},
	} {
		var err error
		if tc.want != agentio.Delivered {
			err = errors.New("exit status 1")
		}
		got, e := receipt([]byte(tc.reply), err)
		if got != tc.want || (e != nil) != (got == agentio.Failed) {
			t.Errorf("%s: %s %v", tc.reply, got, e)
		}
	}
}

func TestOnlyFirstExternalCallOrManualPromptGetsNotes(t *testing.T) {
	const external = `{"hook_event_name":"PreLLMCall","session_id":"s","step":0,"attempt":1,"messages":[{"role":"developer","content":[{"text":"<runtime-context source=\"session_message\" authority=\"runtime_context\">"}]}]}`
	for _, tc := range []struct {
		name, raw   string
		talk, woken bool
	}{
		{"message", external, true, true},
		{"manual", `{"session_id":"s","hook_event_name":"UserPromptSubmit","prompt":"hello"}`, true, false},
		{"observer", strings.Replace(external, "developer", "user", 1), false, false},
		{"ordinary", strings.Replace(external, "session_message", "other", 1), false, false},
		{"retry", strings.Replace(external, `"attempt":1`, `"attempt":2`, 1), false, false},
		{"later step", strings.Replace(external, `"step":0`, `"step":1`, 1), false, false},
		{"child", strings.Replace(external, `"step":0`, `"agent_id":"child"`, 1), false, false},
		{"side chat", `{"session_id":"side","hook_event_name":"UserPromptSubmit","prompt":"hello"}`, false, false},
		{"side stop", `{"session_id":"side","hook_event_name":"Stop"}`, false, false},
		{"invalid", "{", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			p := agenthook.Ports{Host: func() string { return "42" }, Annotations: func(string) string { return "" }, API: func(path string) agenthook.API {
				if path != aiwire.TalkedPath {
					t.Fatalf("unexpected %s", path)
				}
				return func(b []byte) ([]byte, error) {
					calls++
					var req aiwire.TalkedRequest
					if json.Unmarshal(b, &req) != nil || req.Woken != tc.woken || req.SessionID != "s" || req.Host != "42" {
						t.Fatalf("talked: %s", b)
					}
					return []byte(`{"forAi":"welcome"}`), nil
				}
			}}
			var out bytes.Buffer
			Hooks{Ports: p}.Hook("s", strings.NewReader(tc.raw), &out, nil)
			if (calls == 1) != tc.talk || strings.Contains(out.String(), `"additionalContext":"welcome"`) != tc.talk {
				t.Fatalf("calls %d output %s", calls, out.String())
			}
		})
	}
}
