package server

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// pluginsSeen は、ホスト h から見た、ただ 1 つのペアリングしたホストのプラグインの写し（分からなければ nil と false）
func pluginsSeen(h *Hub) (enabled []EnabledPlugin, accepts *bool) {
	p := h.HostPeers().Paired
	if len(p) != 1 || p[0].EnabledPlugins == nil {
		return nil, nil
	}
	return *p[0].EnabledPlugins, p[0].AcceptsPluginMessages
}

// versionOf は、enabled の id のプラグインの版（無ければ空）
func versionOf(enabled []EnabledPlugin, id string) string {
	if i := slices.IndexFunc(enabled, func(p EnabledPlugin) bool { return p.ID == id }); i >= 0 {
		return enabled[i].Version
	}
	return ""
}

// ペアリングしたホストは、有効のプラグイン（ビルトインプラグインも）の id と版と、相手からのプラグインメッセージを許可しているかを伝え合い、変わったら相手が取り直す。
// ビルトインプラグインの版は常駐の版。同じ id で版だけ違う追加プラグインに入れ替えても知らせる
func TestPairedHostsTellTheirPlugins(t *testing.T) {
	serial(t, "接続の確かめと更新の知らせには期限があり、ほかのテストと並べると遅れる")
	crossesHosts(t)
	_, _, a, b := pairedWorlds(t)
	if _, err := b.LinkPlugin("../../test/added-plugins/ex16"); err != nil {
		t.Fatal(err)
	}
	if out, err := b.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex16"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable ex16 = %+v, %v", out, err)
	}

	waitPlugins := func(what string, want func([]EnabledPlugin, *bool) bool) {
		t.Helper()
		// 知らせの POST と写しを取る GET のほかに、同じ相手への先行 GET が終わるまで待つこともある
		deadline := time.Now().Add(3*peerAskTimeout + time.Second)
		for {
			enabled, accepts := pluginsSeen(a)
			if want(enabled, accepts) {
				return
			}
			if time.Now().After(deadline) {
				t.Fatalf("not reached: %s (A's peers: %+v; B's peers: %+v; A sees ex16 %q and base %q, accepts known: %t, accepts: %t)",
					what, a.HostPeers().Paired, b.HostPeers().Paired,
					versionOf(enabled, "ex16"), versionOf(enabled, "@matomezu/base"), accepts != nil, accepts != nil && *accepts)
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
	// 遅い hello でつながらないとされると写しを捨てるので、最初の写しを待つ間は接続を確かめ直す
	asked := time.Now()
	waitPlugins("A sees ex16 on B", func(enabled []EnabledPlugin, accepts *bool) bool {
		if versionOf(enabled, "ex16") == "1.0.0" && versionOf(enabled, "@matomezu/base") == "dev" && accepts != nil && !*accepts {
			return true
		}
		if time.Since(asked) >= peerAskTimeout {
			a.CheckPeers()
			asked = time.Now()
		}
		return false
	})
	// B で ex16 を版だけ違う物に入れ替えると、A に伝わる
	newer := copyDir(t, "../../test/added-plugins/ex16", func(name, text string) string {
		if name == "matomezu.json" {
			return strings.Replace(text, `"1.0.0"`, `"1.1.0"`, 1)
		}
		return text
	})
	// 入れ替えると無効に戻るので、有効にし直す
	if _, err := b.LinkPlugin(newer); err != nil {
		t.Fatal(err)
	}
	if out, err := b.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":["ex16"]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("enable ex16 again = %+v, %v", out, err)
	}
	waitPlugins("A sees ex16 1.1.0 on B", func(enabled []EnabledPlugin, _ *bool) bool { return versionOf(enabled, "ex16") == "1.1.0" })
	// B が A からのプラグインメッセージを許可すると、A に伝わる
	rec := b.pairedHostRecords()[0]
	if out, err := b.Perform(performOne("@matomezu/network:paired-host-receiver-payloads-set", json.RawMessage(`{"receiverPayloads":"accepted"}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
		t.Fatalf("receiver-payloads-set = %+v, %v", out, err)
	}
	waitPlugins("A sees that B accepts", func(_ []EnabledPlugin, accepts *bool) bool { return accepts != nil && *accepts })
	// B で ex16 を無効にすると、A の写しから消える
	if out, err := b.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"`+enabledPluginsSetting+`":[]}}`), nil)); err != nil || !out.OK {
		t.Fatalf("disable ex16 = %+v, %v", out, err)
	}
	waitPlugins("A sees ex16 off on B", func(enabled []EnabledPlugin, _ *bool) bool {
		return enabled != nil && versionOf(enabled, "ex16") == "" && versionOf(enabled, "@matomezu/base") == "dev"
	})
}

// 写しの無い相手（古い版で口が無い・まだ取っていない）と、つながっていない相手のプラグインは、分からない（画面に渡さない）
func TestPluginsOfAPeerWithoutACopyAreUnknown(t *testing.T) {
	t.Parallel()
	b := "b0b1b2b3b4b5b6b7b8b9babbbcbdbebfb0b1b2b3b4b5b6b7b8b9babbbcbdbebf"
	ps := newPeerState()
	ps.known[b] = pairedHostRecord{HostID: b, Name: "desk"}
	ps.live[b] = &PeerLive{HostID: b, State: PeerConnected}
	h := &Hub{}
	h.entrance.Store(&hostEntrance{peers: ps})
	seen := func() ([]EnabledPlugin, *bool) {
		p := h.HostPeers().Paired
		if (p[0].EnabledPlugins == nil) != (p[0].AcceptsPluginMessages == nil) {
			t.Fatalf("only one of them is known: %+v", p[0])
		}
		if p[0].EnabledPlugins == nil {
			return nil, nil
		}
		return *p[0].EnabledPlugins, p[0].AcceptsPluginMessages
	}
	if enabled, accepts := seen(); enabled != nil || accepts != nil {
		t.Errorf("without a copy = %v, %v, want unknown", enabled, accepts)
	}
	ps.copyLocked(b).plugins = &pluginCopy{accepts: true, enabled: []EnabledPlugin{{ID: "x", Version: "1.0.0"}}}
	if enabled, accepts := seen(); len(enabled) != 1 || accepts == nil || !*accepts {
		t.Errorf("with a copy = %v, %v", enabled, accepts)
	}
	ps.live[b].State = PeerUnreachable
	if enabled, accepts := seen(); enabled != nil || accepts != nil {
		t.Errorf("not connected = %v, %v, want unknown", enabled, accepts)
	}
}

// 答えの読み方: 口が無い・答えなかった物は写しを変えず、答えたのに読めない物は写しを捨て（分からない）、id か版が長すぎる・空の物は落とす
func TestReadPluginsAnswer(t *testing.T) {
	t.Parallel()
	many := make([]EnabledPlugin, pluginsMax+1)
	for i := range many {
		many[i] = EnabledPlugin{ID: "p", Version: "1.0.0"}
	}
	tooMany, _ := json.Marshal(pluginsAnswer{EnabledPlugins: many})
	long := strings.Repeat("a", 215)
	longVersion := strings.Repeat("1", pluginVersionMax+1)
	for _, c := range []struct {
		what    string
		status  int
		body    string
		ok      bool
		enabled []EnabledPlugin // nil なら写しを捨てる
		accepts bool
	}{
		{"an old peer without the endpoint", http.StatusNotFound, "404 page not found", false, nil, false},
		{"an error", http.StatusServiceUnavailable, "closed", false, nil, false},
		{"broken JSON", http.StatusOK, "{", true, nil, false},
		{"no list", http.StatusOK, `{"acceptsPluginMessages":true}`, true, nil, false},
		{"a null list", http.StatusOK, `{"acceptsPluginMessages":true,"enabledPlugins":null}`, true, nil, false},
		{"too many", http.StatusOK, string(tooMany), true, nil, false},
		{"an old list of ids", http.StatusOK, `{"acceptsPluginMessages":true,"enabledPlugins":["@matomezu/base"]}`, true, nil, false},
		{"a long or empty id or version is dropped", http.StatusOK, `{"acceptsPluginMessages":true,"enabledPlugins":[` +
			`{"id":"@matomezu/base","version":"dev"},{"id":"` + long + `","version":"1.0.0"},{"id":"","version":"1.0.0"},` +
			`{"id":"x","version":""},{"id":"y"},{"id":"z","version":"` + longVersion + `"}]}`, true, []EnabledPlugin{{ID: "@matomezu/base", Version: "dev"}}, true},
	} {
		got, ok := readPluginsAnswer(c.status, []byte(c.body))
		if ok != c.ok || (got == nil) != (c.enabled == nil) || (got != nil && (!slices.Equal(got.enabled, c.enabled) || got.accepts != c.accepts)) {
			t.Errorf("%s: got %+v, %v", c.what, got, ok)
		}
	}
}

// 受けるプラグインの id は、JS の文字列の長さで 214 まで
func TestFitsPluginID(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		id   string
		want bool
	}{
		{"", false},
		{"@foo/bar", true},
		{strings.Repeat("a", 214), true},
		{strings.Repeat("a", 215), false},
		{strings.Repeat("😀", 107), true}, // 1 字が 2 単位
		{strings.Repeat("😀", 108), false},
	} {
		if got := fitsPluginID(c.id); got != c.want {
			t.Errorf("fitsPluginID(%d bytes) = %v, want %v", len(c.id), got, c.want)
		}
	}
}
