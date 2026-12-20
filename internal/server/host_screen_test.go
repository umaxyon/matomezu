package server

import (
	"testing"
)

// 相手は hello で画面のポートと OS を名乗り、こちらはそれをほかのホストの様子と AI 用ホストリストに載せる（同じ機の常駐を見分ける）
func TestHelloTellsTheScreenPortAndOS(t *testing.T) {
	t.Parallel()
	a, b, _, _ := pair(t)
	url := "http://127.0.0.1:5300/"
	b.screenURL.Store(&url)
	setHostSettings(t, b, `{"@matomezu/base:user-name":"b-renamed"}`) // 名前が変わると A が hello を頼み直す
	want := hostOSOf(false)
	waitFor(t, "A shows B's screen port and OS", func() bool {
		p := a.HostPeers().Paired
		return len(p) == 1 && p[0].State == PeerConnected && p[0].ScreenPort == 5300 && p[0].OS == want
	})
	out, err := a.Workrooms(WorkroomsQuery{})
	if err != nil {
		t.Fatal(err)
	}
	list, ok := out.(aiHostList)
	if !ok || list.Hosts == nil || len(*list.Hosts) != 1 {
		t.Fatalf("host list %+v", out)
	}
	if h := (*list.Hosts)[0]; h.ScreenPort != 5300 || h.OS != want {
		t.Fatalf("host list entry %+v", h)
	}
}

func TestScreenPortAndHostOS(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	if got := h.screenPort(); got != 0 {
		t.Errorf("no URL: %d", got)
	}
	for url, want := range map[string]int{"http://127.0.0.1:7230/": 7230, "http://127.0.0.1/": 0, "::": 0} {
		h.screenURL.Store(&url)
		if got := h.screenPort(); got != want {
			t.Errorf("%q: %d, want %d", url, got, want)
		}
	}
	if hostOSOf(true) != HostOSWSL || knownHostOS("plan9") != "" || knownHostOS(HostOSMac) != HostOSMac {
		t.Error("host OS")
	}
}
