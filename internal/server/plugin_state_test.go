package server

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// 入れた追加プラグインの様子（matomezu list-plugins）: 有効・定義の一部が効いていない・依存先が足りない・組めずに無効に戻した・利用者が無効にした・立つときに読めずに外した
func TestPluginStates(t *testing.T) {
	t.Parallel()
	eng := testEngine(t)
	var bundles []*plugin.Bundle
	for _, name := range []string{"ex2", "ex14", "ex3", "ex4"} {
		b, err := plugin.Build("../../test/added-plugins/"+name, eng.Modules())
		if err != nil {
			t.Fatal(err)
		}
		bundles = append(bundles, b)
	}
	h, err := NewHub(joinStore(t), eng, bundles...)
	if err != nil {
		t.Fatal(err)
	}
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex2","ex14","ex3"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable = %+v, %v", out, err)
	}
	c := h.Join("")
	if ok, err := h.SetWindowWarnings(c.id, json.RawMessage(`[{"code":"W016","plugin":"ex2","params":{"widget":"ex2:w","target":"ex2:x","slot":"top"}}]`)); !ok || err != nil {
		t.Fatalf("set = %v %v", ok, err)
	}
	h.mu.Lock()
	h.failed = map[string]pluginFailure{"ex3": {reason: "boom"}}
	h.mu.Unlock()
	dropped, err := filepath.Abs("../../test/added-plugins/ex13")
	if err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(dropped, errors.New("broken"))
	want := []plugin.State{
		{ID: "ex2", Version: "1.0.0", State: "on", Warned: true},
		{ID: "ex14", Version: "1.0.0", State: "unmet", Unmet: []plugin.Unmet{{Kind: plugin.UnmetMissing, Dependency: "ex9"}}},
		{ID: "ex3", Version: "1.0.0", State: "failed", Reason: "boom"},
		{ID: "ex4", Version: "1.0.0", State: "off"},
		{ID: "ex13", State: "dropped"},
	}
	got := h.PluginStates()
	for i := range got {
		if i < len(want) && want[i].Version != "" {
			want[i].Version = got[i].Version // 版は見本の matomezu.json に任せる
		}
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("states = %+v\nwant %+v", got, want)
	}
	if !h.Dropped("ex13") || h.Dropped("ex2") {
		t.Fatal("dropped")
	}
}

// コマンドの口: 合言葉が要る。disable は変わったかを返し、立つときに読めずに外した物はアンインストールするよう断る。reset-ui-mapping は UI マッピングの差分を消す
func TestPluginCommandRoutes(t *testing.T) {
	t.Parallel()
	s, h := newServerOn(t, Options{}, joinStore(t))
	if _, err := h.addFromDir("../../test/added-plugins/ex2"); err != nil {
		t.Fatal(err)
	}
	turnOn(t, h, "ex2")
	for _, r := range [][2]string{{"GET", "/api/plugins"}, {"POST", "/api/plugins/disable"}, {"POST", "/api/settings/reset-ui-mapping"}} {
		if code, _ := send(t, r[0], s.URL+r[1], `{"id":"ex2"}`, nil); code != 401 {
			t.Fatalf("%s without the password = %d", r[1], code)
		}
	}
	if _, got := send(t, "GET", s.URL+"/api/plugins", "", ai); !strings.Contains(got, `"ok":true`) || !strings.Contains(got, `"id":"ex2"`) || !strings.Contains(got, `"state":"on"`) {
		t.Fatalf("list = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/plugins/disable", `{"id":"ex2"}`, ai); got != `{"changed":true,"ok":true}` {
		t.Fatalf("disable = %s", got)
	}
	if files, _ := h.Plugins(); len(files) != 1 || !files[0].Disabled {
		t.Fatalf("plugins after disable = %+v", files)
	}
	if _, got := send(t, "POST", s.URL+"/api/plugins/disable", `{"id":"ex2"}`, ai); got != `{"changed":false,"ok":true}` {
		t.Fatalf("disable again = %s", got)
	}
	if _, got := send(t, "POST", s.URL+"/api/plugins/disable", `{"id":"nope"}`, ai); !strings.Contains(got, `"ok":false`) {
		t.Fatalf("disable an unknown one = %s", got)
	}
	dropped, err := filepath.Abs("../../test/added-plugins/ex13")
	if err != nil {
		t.Fatal(err)
	}
	h.NoteDropped(dropped, errors.New("broken"))
	if _, got := send(t, "POST", s.URL+"/api/plugins/disable", `{"id":"ex13"}`, ai); !strings.Contains(got, "uninstall-plugin ex13") {
		t.Fatalf("disable a dropped one = %s", got)
	}

	const mapping = "@matomezu/base:ui-mapping-changes"
	if _, got := send(t, "POST", s.URL+"/api/settings/reset-ui-mapping", "", ai); got != `{"changed":false,"ok":true}` {
		t.Fatalf("reset with no changes = %s", got)
	}
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+mapping+`":{"@matomezu/base:top":{"hidden":["a"]}}}}`), nil)); err != nil || !out.OK {
		t.Fatalf("set the mapping = %+v, %v", out, err)
	}
	screen := listen(t, s.URL)
	next(t, screen) // hello
	if _, got := send(t, "POST", s.URL+"/api/settings/reset-ui-mapping", "", ai); got != `{"changed":true,"ok":true}` {
		t.Fatalf("reset = %s", got)
	}
	if got := next(t, screen); !strings.HasPrefix(got, "changed ") || strings.Contains(got, mapping) || !strings.Contains(got, enabledPluginsSetting) {
		t.Fatalf("event = %s", got)
	}
	settings, _ := h.Data()
	if strings.Contains(string(settings), mapping) || !strings.Contains(string(settings), enabledPluginsSetting) {
		t.Fatalf("settings = %s", settings)
	}
}

// 定義の一部が効いていない物とする窓の warning の番号は、画面の設定の行（web/src/plugins/base/settings/enabled-plugins.ts の WINDOW_WARNED）と同じ
func TestWindowWarnedCodesAreTheScreens(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../web/src/plugins/base/settings/enabled-plugins.ts")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`WINDOW_WARNED[^=]*= new Set\(\[([^\]]*)\]\)`).FindStringSubmatch(string(b))
	if m == nil {
		t.Fatal("WINDOW_WARNED is not found")
	}
	var codes []string
	for _, c := range regexp.MustCompile(`"(W\d+)"`).FindAllStringSubmatch(m[1], -1) {
		codes = append(codes, c[1])
	}
	if !slices.Equal(slices.Sorted(slices.Values(codes)), slices.Sorted(slices.Values(windowWarnedCodes))) {
		t.Fatalf("WINDOW_WARNED = %v, windowWarnedCodes = %v", codes, windowWarnedCodes)
	}
}
