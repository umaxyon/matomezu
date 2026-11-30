package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// B がアバターと利用者名を変えると、知らせを受けた A が hello を頼み直して画像を取り、ペアリングしたホストのレコードに書く。B がアバターを外すと、A のレコードからも外れる
func TestAvatarReachesThePairedHost(t *testing.T) {
	t.Parallel()
	network(t)
	a, b, _, _ := pair(t)
	waitFor(t, "both connected", func() bool {
		pa, pb := a.HostPeers().Paired, b.HostPeers().Paired
		return len(pa) == 1 && pa[0].State == PeerConnected && len(pb) == 1 && pb[0].State == PeerConnected
	})
	info, err := b.ImportAsset(rasterBytes(t, "png", 4, 4))
	if err != nil {
		t.Fatal(err)
	}
	setHostSettings(t, b, `{"@matomezu/base:avatar":"`+info.Asset+`","@matomezu/base:user-name":"b-renamed"}`)
	// 窓に見せる様子は、レコードが変わったあと followPeers が読み直して追う（待たない）ので、それも待つ
	waitFor(t, "A keeps B's avatar and name, and tells the windows", func() bool {
		r := a.pairedHostRecords()[0]
		return r.Avatar == info.Asset && r.UserName == "b-renamed" && a.HostPeers().Paired[0].Avatar == info.Asset
	})
	if got, err := a.Asset(info.Asset); err != nil || got == nil {
		t.Fatalf("A has not put the picture: %v", err)
	}
	setHostSettings(t, b, `{"@matomezu/base:avatar":null}`)
	waitFor(t, "A drops B's avatar", func() bool {
		return a.pairedHostRecords()[0].Avatar == "" && a.HostPeers().Paired[0].Avatar == ""
	})
}

// 相手が答えた id と違う画像が届いたら、レコードには前の値を残す。古い版の相手（avatar を答えない）は、アバターが無いと読む
func TestKeepPeerAvatarKeepsTheOldOneWhenThePictureDiffers(t *testing.T) {
	t.Parallel()
	network(t)
	h := emptyHub(t)
	png := rasterBytes(t, "png", 2, 2)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(png) }))
	defer srv.Close()
	was, told := strings.Repeat("a", 64), strings.Repeat("b", 64)
	if got := h.keepPeerAvatar(srv.Client(), srv.URL, was, told); got != was {
		t.Fatalf("keepPeerAvatar = %s, want the old one", got)
	}
	if got := h.keepPeerAvatar(srv.Client(), srv.URL, was, ""); got != "" {
		t.Fatalf("keepPeerAvatar = %s, want none", got)
	}
}
