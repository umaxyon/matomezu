package program

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// agentapi を持つ実行ファイルは、ハブがつなぐ所と鍵も渡したときだけ答える
func TestAgentAPIExe(t *testing.T) {
	env := map[string]string{agentAPIExeEnv: "/hub/language_server", agentAPIAddrEnv: "localhost:1", agentAPITokEnv: "t"}
	if got := AgentAPIExe(func(k string) string { return env[k] }); got != "/hub/language_server" {
		t.Errorf("got %q", got)
	}
	for _, k := range []string{agentAPIAddrEnv, agentAPITokEnv} {
		less := map[string]string{}
		for kk, v := range env {
			if kk != k {
				less[kk] = v
			}
		}
		if got := AgentAPIExe(func(k string) string { return less[k] }); got != "" {
			t.Errorf("without %s: got %q", k, got)
		}
	}
}

// 無い会話は、ハブが答えた NotFound で見分ける（ほかの失敗は無い会話にしない）
func TestConversationMissing(t *testing.T) {
	notFound, err := os.ReadFile(filepath.Join("testdata", "agentapi-metadata-notfound.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !ConversationMissing(notFound) {
		t.Error("NotFound is not read as missing")
	}
	for _, out := range []string{`{"error": "ANTIGRAVITY_LS_ADDRESS is not set"}`, `{"response": {}}`, "", "not json"} {
		if ConversationMissing([]byte(out)) {
			t.Errorf("%q is read as missing", out)
		}
	}
}

// 本文は、- で始まっても引数と読まれないよう -- のあとに置く
func TestSendArgs(t *testing.T) {
	if got := SendArgs("c1", "--title=x"); !slices.Equal(got, []string{"agentapi", "send-message", "--", "c1", "--title=x"}) {
		t.Errorf("got %q", got)
	}
}

// サイドカーは、SidecarArgs を立て、引数や権限を宣言しない（宣言すると、プラグインが無効で始まる）
func TestSidecarDefinition(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("..", "sidecars", "*", "sidecar.json"))
	if err != nil || len(files) != 1 {
		t.Fatalf("sidecars: %v %v", files, err)
	}
	data, err := os.ReadFile(files[0])
	if err != nil {
		t.Fatal(err)
	}
	var s map[string]json.RawMessage
	if err := json.Unmarshal(data, &s); err != nil {
		t.Fatal(err)
	}
	for k := range s {
		if !slices.Contains([]string{"command", "args", "restart_policy", "display_name", "description"}, k) {
			t.Errorf("sidecar.json has %q", k)
		}
	}
	var argv []string
	if err := json.Unmarshal(s["args"], &argv); err != nil || !slices.Equal(argv, SidecarArgs) || string(s["command"]) != `"matomezu"` {
		t.Errorf("command %s args %q", s["command"], argv)
	}
}

// CLI の本体だけを CLI と見る（デスクトップ版のハブは language_server）
func TestIsCLI(t *testing.T) {
	if !IsCLI("agy") || IsCLI("language_server") || IsCLI("") {
		t.Error("IsCLI")
	}
}
