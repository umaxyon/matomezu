package program

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// testdata/hooks-list.json は、Codex 0.177.3 の app-server の hooks/list の答え（利用者のフック 1 つ、matomezu のフックの変わった物 2 つ・承認していない物・承認した物、ほかのプラグインの変わった物）。
// matomezu のフックの中身の印は bundled
const bundled = "sha256:66844c34e46571746102cb4b2b5128d6254c7d69e5c484733a2adda110c0ccdf"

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
	if !HooksStopped(list) || !HooksStopped([]byte(`{"data":[]}`), list) || HooksStopped([]byte(`{"data":[]}`)) {
		t.Fatal("HooksStopped, want true when one of the lists has a modified or untrusted hook of matomezu")
	}
	edits, foreign, err := ChangedHooks(list, bundled)
	stop := "matomezu@matomezu:hooks/hooks.json:stop:0:0"
	prompt := "matomezu@matomezu:hooks/hooks.json:user_prompt_submit:0:0"
	if err != nil || foreign || len(edits) != 2 || edits[stop] == nil || edits[prompt] == nil {
		t.Fatalf("ChangedHooks = %v, %v, %v, want only the modified hooks %s and %s (not the untrusted one)", edits, foreign, err, stop, prompt)
	}
	if got := edits[stop].(map[string]string)["trusted_hash"]; got != states[stop].hash || got == "" {
		t.Fatalf("trusted_hash = %q, want the current hash %q", got, states[stop].hash)
	}
	// Codex の読む中身が包みと違えば、どれも承認しない
	if edits, foreign, _ := ChangedHooks(list, "sha256:00"); !foreign || len(edits) != 0 {
		t.Fatalf("ChangedHooks with other contents = %v, %v, want none and foreign", edits, foreign)
	}
	trusted := map[string]hookState{stop: {status: hookTrusted}, prompt: {status: hookManaged}}
	if stopped(trusted) {
		t.Fatal("trusted and managed hooks are stopped, want running")
	}
}

// BundleHash の値は、Codex 0.177.3 の数え方を写した物で、本物のプラグインのキャッシュでは Codex の答えた中身の印と一致した（Windows では 0.169.0 と 0.179.0 で確かめた）。
// Codex は名前を OS の区切りのまま数えるので、値は区切りごとに違う
func TestBundleHash(t *testing.T) {
	root := t.TempDir()
	for name, text := range map[string]string{
		"hooks/hooks.json":          `{"hooks":{}}`,
		".codex-plugin/plugin.json": `{"name":"matomezu"}`,
		"__pycache__/a.pyc":         "x",
		"notes.md":                  "# skill\n",
	} {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := BundleHash(root)
	want := map[rune]string{
		'/':  "sha256:d99ccc66fa1aa393333126b3a9244012a43a6d60b9929e71790c872b5339cc77",
		'\\': "sha256:42f1071d73c808ce4596b74b879ebcc0ffdcd13366c56dc44b3121a999a2a739",
	}[filepath.Separator]
	if err != nil || got != want {
		t.Fatalf("BundleHash = %q, %v, want %q", got, err, want)
	}
}

// 直し方の文: matomezu run が動く OS でだけ、matomezu run のコマンドを出す
func TestReopenTexts(t *testing.T) {
	for _, text := range []func(bool) string{TrustedText, ReapproveText} {
		if !strings.Contains(text(true), "matomezu run codex resume") || strings.Contains(text(false), "matomezu run") || !strings.Contains(text(false), "open it again") {
			t.Errorf("texts = %q / %q", text(true), text(false))
		}
	}
	if fix := StoppedFixInRun("S1"); !strings.Contains(fix, "`matomezu run codex resume S1`") {
		t.Errorf("fix = %q", fix)
	}
}

// 呼び出しの _meta からは、利用者の入力で始まったターンの id だけを読む（値は Codex 0.180.0 の物）
func TestUserTurn(t *testing.T) {
	for meta, want := range map[string]string{
		`{"x-codex-turn-metadata":{"turn_id":"t1","turn_trigger":"user"}}`: "t1",
		`{"x-codex-turn-metadata":{"turn_id":"t1","turn_trigger":"goal"}}`: "",
		`{"x-codex-turn-metadata":{"turn_id":"t1"}}`:                       "",
		`{"threadId":"S1"}`: "",
		``:                  "",
	} {
		if got := UserTurn([]byte(meta)); got != want {
			t.Errorf("%s: %q, want %q", meta, got, want)
		}
	}
}
