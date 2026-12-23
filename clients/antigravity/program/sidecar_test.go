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

// ReadHubEnv は、ハブのつなぐ所と鍵がそろっているときだけ接続情報と真を返す
func TestReadHubEnv(t *testing.T) {
	env := map[string]string{agentAPIAddrEnv: "localhost:37339", agentAPITokEnv: "secret", agentAPIVerEnv: "hub-2.43.0"}
	got, ok := ReadHubEnv(func(k string) string { return env[k] })
	if !ok || got.Address != "localhost:37339" || got.Token != "secret" || got.Version != "hub-2.43.0" {
		t.Fatalf("got = %+v, ok = %v", got, ok)
	}
	if _, ok := ReadHubEnv(func(k string) string {
		if k == agentAPITokEnv {
			return ""
		}
		return env[k]
	}); ok {
		t.Fatal("expected ok=false without token")
	}
}
