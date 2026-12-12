package program

import (
	"os"
	"testing"
)

// testdata/hooks-list.json は、Codex 0.177.3 の app-server の hooks/list の答え（利用者のフック 1 つ、matomezu のフックの変わった物 2 つ・承認していない物・承認した物、ほかのプラグインの変わった物）
func TestHookStates(t *testing.T) {
	list, err := os.ReadFile("testdata/hooks-list.json")
	if err != nil {
		t.Fatal(err)
	}
	states, err := hookStates(list)
	if err != nil {
		t.Fatal(err)
	}
	if len(states) != 4 {
		t.Fatalf("matomezu's hooks = %v, want the 4 of the plugin matomezu@matomezu", states)
	}
	if !stopped(states) {
		t.Fatal("stopped = false, want true while a hook is modified or untrusted")
	}
	changed := changedHooks(states)
	stop := "matomezu@matomezu:hooks/hooks.json:stop:0:0"
	prompt := "matomezu@matomezu:hooks/hooks.json:user_prompt_submit:0:0"
	if len(changed) != 2 || changed[stop] == nil || changed[prompt] == nil {
		t.Fatalf("changedHooks = %v, want only the modified hooks %s and %s (not the untrusted one)", changed, stop, prompt)
	}
	if got := changed[stop].(map[string]string)["trusted_hash"]; got != states[stop].hash || got == "" {
		t.Fatalf("trusted_hash = %q, want the current hash %q", got, states[stop].hash)
	}
	trusted := map[string]hookState{stop: {status: hookTrusted}, prompt: {status: hookManaged}}
	if stopped(trusted) || len(changedHooks(trusted)) != 0 {
		t.Fatal("trusted and managed hooks are stopped or changed, want neither")
	}
}
