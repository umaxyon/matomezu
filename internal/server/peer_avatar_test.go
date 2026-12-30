package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/peer"
)

// B がアバターと利用者名を変えると、知らせを受けた A が hello を頼み直して画像を取り、ペアリングしたホストのレコードに書く。B がアバターを外すと、A のレコードからも外れる
func TestAvatarReachesThePairedHost(t *testing.T) {
	t.Parallel()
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
	h := emptyHub(t)
	png := rasterBytes(t, "png", 2, 2)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(png) }))
	defer srv.Close()
	was, told := strings.Repeat("a", 64), strings.Repeat("b", 64)
	if got, _ := h.keepPeerAvatar(srv.Client(), "h2", srv.URL, was, told); got != was {
		t.Fatalf("keepPeerAvatar = %s, want the old one", got)
	}
	if ids, err := h.store.AssetIDs(); err != nil || len(ids) != 0 {
		t.Fatalf("kept the picture that is not the one it told: %v, %v", ids, err)
	}
	if got, _ := h.keepPeerAvatar(srv.Client(), "h2", srv.URL, was, ""); got != "" {
		t.Fatalf("keepPeerAvatar = %s, want none", got)
	}
}

// 相手が hello の変わった知らせを続けて送っても、確かめ直しは積み上がらない（している間に届いた分は、終わってからの 1 度にまとまる）
func TestHelloNoticesDoNotPileUpChecks(t *testing.T) {
	t.Parallel()
	a, b, as, _ := pair(t)
	waitFor(t, "both connected", func() bool {
		pa, pb := a.HostPeers().Paired, b.HostPeers().Paired
		return len(pa) == 1 && pa[0].State == PeerConnected && len(pb) == 1 && pb[0].State == PeerConnected
	})
	ps, bID := a.entrance.Load().peers, b.selfHostID()
	asked := func() int {
		ps.mu.Lock()
		defer ps.mu.Unlock()
		return int(ps.helloAsked[bID])
	}
	const notices = 20
	before := asked()
	c := peerClient(b.entrance.Load(), a.selfHostID())
	// 確かめを、レコードに書く手前で止めておく
	a.connectedMu.Lock()
	for range notices {
		resp, err := c.Post("https://"+addrOf(as)+peer.HelloPath, "", nil)
		if err != nil {
			a.connectedMu.Unlock()
			t.Fatal(err)
		}
		resp.Body.Close()
	}
	a.connectedMu.Unlock()
	waitFor(t, "a check for the notices", func() bool { return asked() > before })
	waitFor(t, "the checks end", func() bool {
		ps.mu.Lock()
		defer ps.mu.Unlock()
		return ps.fetching["hello "+bID] == fetchIdle
	})
	// つなぎ直しなど、知らせのほかの確かめが混ざることがあるので、知らせの数よりずっと少ない事だけを見る
	if n := asked() - before; n >= notices/2 {
		t.Fatalf("%d checks for %d notices", n, notices)
	}
}

// 替えたアバターの画像を起動のあとに上限の近くまで置いたら、もう取らず、前のアバターのままにする。名前の変更は届く
func TestAvatarsOfAPairedHostStopAtTheLimit(t *testing.T) {
	t.Parallel()
	a, b, _, _ := pair(t)
	change := func(size int, name string) string {
		t.Helper()
		info, err := b.ImportAsset(rasterBytes(t, "png", size, size))
		if err != nil {
			t.Fatal(err)
		}
		setHostSettings(t, b, `{"@matomezu/base:avatar":"`+info.Asset+`","@matomezu/base:user-name":"`+name+`"}`)
		waitFor(t, "A hears the name "+name, func() bool { return a.pairedHostRecords()[0].UserName == name })
		return info.Asset
	}
	first := change(4, "first")
	waitFor(t, "A keeps the first avatar", func() bool { return a.pairedHostRecords()[0].Avatar == first })
	a.connectedMu.Lock()
	put := a.peerAvatarBytes[b.selfHostID()]
	a.countPeerAvatarLocked(b.selfHostID(), peerAvatarBytesMax-maxAsset-put+1) // 一番大きい画像がちょうど入らなくなるまで
	a.connectedMu.Unlock()
	if put == 0 {
		t.Fatal("the avatar A put is not counted")
	}
	second := change(5, "second")
	if got := a.pairedHostRecords()[0].Avatar; got != first {
		t.Fatalf("avatar = %s, want the first one", got)
	}
	if has, err := a.store.HasAsset(second); err != nil || has {
		t.Fatalf("A put an avatar over the limit: %v", err)
	}
}
