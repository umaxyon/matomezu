package server

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/peer"
)

// testHost は、ホストどうしの入口を hub に用意する（127.0.0.1 だけで待つ）。覚えたポートは *saved に入る
func testHost(t *testing.T, h *Hub, port int, saved *int) *peer.Identity {
	t.Helper()
	return testHostOn(t, h, port, saved, "")
}

// testHostOn は、testHost の、機の鍵 machine のホスト（同機ホストを組むテスト用）
func testHostOn(t *testing.T, h *Hub, port int, saved *int, machine string) *peer.Identity {
	t.Helper()
	return openTestHost(t, h, port, saved, HostConfig{MachineKey: []byte(machine)})
}

func openTestHost(t *testing.T, h *Hub, port int, saved *int, config HostConfig) *peer.Identity {
	t.Helper()
	id, err := peer.LoadOrCreate(filepath.Join(t.TempDir(), "host.key"))
	if err != nil {
		t.Fatal(err)
	}
	h.SetBuild(Build{Version: "dev"})
	config.Identity = id
	config.Port = port
	config.SavePort = func(p int) error { *saved = p; return nil }
	config.OSHostName = "desk"
	config.Loopback = true
	h.SetHostEntrance(config)
	cleanup(t, h.CloseHostEntrance)
	return id
}

func setHostSettings(t *testing.T, h *Hub, values string) {
	t.Helper()
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":`+values+`}`), nil)); err != nil || !out.OK {
		t.Fatalf("settings-set = %+v, %v", out, err)
	}
}

// waitHost は、入口の様子が ok になるまで待つ（開け閉めは h.mu の外で、あとから行う）
func waitHost(t *testing.T, h *Hub, ok func(HostStatus) bool) HostStatus {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		s := h.HostStatus()
		if ok(s) {
			return s
		}
		if time.Now().After(deadline) {
			t.Fatalf("host status = %+v", s)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func askPairing(t *testing.T, s HostStatus) map[string]any {
	t.Helper()
	other, err := peer.LoadOrCreate(filepath.Join(t.TempDir(), "other.key"))
	if err != nil {
		t.Fatal(err)
	}
	commit := `{"step":"commit","name":"other","userName":"","port":1,"commit":"` + peer.CommitOf(peer.NewNonce()) + `"}`
	res, err := peer.Client(other, s.HostID, peer.Protocol, 5*time.Second).Post("https://"+net.JoinHostPort("127.0.0.1", strconv.Itoa(s.Port))+peer.PairingPath, "application/json", strings.NewReader(commit))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("pairing = %d", res.StatusCode)
	}
	var body map[string]any
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	return body
}

// 「ほかのホストとつなぐ」が入なら入口を開き、ペアリングの頼みに名前とホスト id を答える。切なら閉じる。取ったポートは覚え、開き直しても同じ番号で待つ
func TestTheHostEntranceFollowsTheSetting(t *testing.T) {
	serial(t, "閉じたポートを誰も取らないことを当てにする（つながらないこと・同じ番号で開き直すこと）")
	h := emptyHub(t)
	saved := 0
	id := testHost(t, h, 0, &saved)
	if s := waitHost(t, h, func(s HostStatus) bool { return s.HostID != "" }); s.Open || s.Name != "desk" {
		t.Fatalf("before = %+v", s)
	}
	w := h.Join("")
	<-w.ch // hello

	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u","@matomezu/network:host-name":"Masa の Mac"}`)
	s := waitHost(t, h, func(s HostStatus) bool { return s.Open })
	if s.Port == 0 || saved != s.Port || s.Name != "Masa の Mac" || s.HostID != id.HostID {
		t.Fatalf("open = %+v (saved %d)", s, saved)
	}
	body := askPairing(t, s)
	if body["hostId"] != id.HostID || body["name"] != "Masa の Mac" || body["nonce"] == "" {
		t.Fatalf("pairing body = %v", body)
	}
	told := false
	for !told {
		select {
		case e := <-w.ch:
			told = e.name == "host-status"
		case <-time.After(5 * time.Second):
			t.Fatal("the windows were not told")
		}
	}

	port := s.Port
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":false}`)
	s = waitHost(t, h, func(s HostStatus) bool { return !s.Open })
	if s.Port != 0 || s.Addrs != nil {
		t.Fatalf("closed = %+v", s)
	}
	if c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), time.Second); err == nil {
		c.Close()
		t.Fatal("the entrance still listens after it was turned off")
	}

	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	if s = waitHost(t, h, func(s HostStatus) bool { return s.Open }); s.Port != port {
		t.Fatalf("reopened on %d, kept %d", s.Port, port)
	}
}

// 覚えたポートがほかに使われていれば、取り直さずに開かず、そのポートと port-in-use を見せる。空けば、入れ直して同じ番号で開く
func TestTheHostEntranceDoesNotTakeAnotherPortWhenTheKeptOneIsTaken(t *testing.T) {
	serial(t, "空けたポートを誰も取らないことを当てにする（同じ番号で開き直すこと）")
	taken, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	kept := taken.Addr().(*net.TCPAddr).Port
	h := emptyHub(t)
	saved := 0
	testHost(t, h, kept, &saved)
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	s := waitHost(t, h, func(s HostStatus) bool { return s.Failed != "" })
	if s.Open || s.Failed != HostPortInUse || s.Port != kept || saved != 0 {
		t.Fatalf("taken = %+v, saved %d", s, saved)
	}
	taken.Close()
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":false}`)
	waitHost(t, h, func(s HostStatus) bool { return s.Failed == "" })
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	if s = waitHost(t, h, func(s HostStatus) bool { return s.Open }); s.Port != kept {
		t.Fatalf("reopened = %+v, kept %d", s, kept)
	}
}

// 取ったポートは、保存に失敗しても、この起動の間は覚える（開き直しても同じ番号で待つ）。保存の関数が無ければ覚えるだけ
func TestKeepPortInKeepsThePortWhenSavingFails(t *testing.T) {
	t.Parallel()
	kept := 0
	keepPortIn(&kept, func(int) error { return errors.New("disk full") }, 4100, "the port")
	if kept != 4100 {
		t.Fatalf("kept = %d after the save failed", kept)
	}
	keepPortIn(&kept, nil, 4200, "the port")
	if kept != 4200 {
		t.Fatalf("kept = %d without a save", kept)
	}
}

// 入口が自分で止まれば（閉じたのでなく）、開いていない様子（listen）にして窓に知らせる
func TestTheHostEntranceTellsWhenItStops(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	saved := 0
	testHost(t, h, 0, &saved)
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	waitHost(t, h, func(s HostStatus) bool { return s.Open })
	w := h.Join("")
	<-w.ch // hello
	e := h.entrance.Load()
	e.mu.Lock()
	e.ln.Close()
	e.mu.Unlock()
	// 様子は窓への知らせで確かめる。入口を用意したときと設定を変えたときの開け閉めの頼みが重なると、残った頼みが止まったあとで設定のとおりに開き直し、開いていない様子はすぐ消える
	for {
		select {
		case ev := <-w.ch:
			var s HostStatus
			if ev.name == "host-status" && json.Unmarshal(ev.data, &s) == nil && !s.Open {
				if s.Failed != HostListen {
					t.Fatalf("stopped = %+v", s)
				}
				return
			}
		case <-time.After(5 * time.Second):
			t.Fatal("the windows were not told")
		}
	}
}

// AI は「ほかのホストとつなぐ」を変えられない（利用者だけが変える項目）
func TestAICannotTurnOnTheHostEntrance(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	saved := 0
	testHost(t, h, 0, &saved)
	ai, err := h.joinedAIForTest()
	if err != nil {
		t.Fatal(err)
	}
	p := performOne("@matomezu/base:settings-set", json.RawMessage(`{"values":{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}}`), nil)
	p.By, p.Participant = "ai", ai
	if out, err := h.Perform(p); err != nil || out.OK || !strings.Contains(out.Detail, "only by the user") {
		t.Fatalf("the AI's settings-set = %+v, %v", out, err)
	}
	time.Sleep(50 * time.Millisecond)
	if h.HostStatus().Open {
		t.Fatal("the entrance opened")
	}
}

// 常駐が止まるとき（CloseHostEntrance）のあとは、設定が入のままでも開き直さない
func TestTheHostEntranceStaysClosedAfterCloseHostEntrance(t *testing.T) {
	serial(t, "閉じたポートを誰も取らないことを当てにする（つながらないこと）")
	h := emptyHub(t)
	saved := 0
	testHost(t, h, 0, &saved)
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	port := waitHost(t, h, func(s HostStatus) bool { return s.Open }).Port
	h.CloseHostEntrance()
	setHostSettings(t, h, `{"@matomezu/network:host-name":"again"}`)
	time.Sleep(50 * time.Millisecond)
	if c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), time.Second); err == nil {
		c.Close()
		t.Fatal("the entrance opened again after CloseHostEntrance")
	}
}

// 覚えたポートが使われているとき、利用者が選び直すと、空いている番号で開いてその番号を覚える。使われていなければ断る
func TestRepickingTheHostPortOpensOnAFreeOne(t *testing.T) {
	t.Parallel()
	taken, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer taken.Close()
	kept := taken.Addr().(*net.TCPAddr).Port
	h := emptyHub(t)
	saved := 0
	testHost(t, h, kept, &saved)
	setHostSettings(t, h, `{"@matomezu/network:connect-hosts":true,"@matomezu/base:user-name":"u"}`)
	waitHost(t, h, func(s HostStatus) bool { return s.Failed == HostPortInUse })
	if err := h.RepickHostPort(); err != nil {
		t.Fatal(err)
	}
	s := waitHost(t, h, func(s HostStatus) bool { return s.Open })
	if s.Port == kept || saved != s.Port || s.Failed != "" {
		t.Fatalf("repicked = %+v, saved %d, kept %d", s, saved, kept)
	}
	if err := h.RepickHostPort(); err == nil {
		t.Fatal("repicked an open entrance")
	}
}

// 番号は、空いていると答えられるまで取り直す。上限まで取っても塞がっていれば最後に取った番号、答えられなければそのとき取った番号。
// 確かめる物が無ければ、取った番号をそのまま使う
func TestPickPort(t *testing.T) {
	t.Parallel()
	errClosed := errors.New("closed")
	cases := []struct {
		name   string
		taken  int   // 初めのいくつが塞がっているか
		fail   bool  // 確かめると誤りを返す
		none   bool  // 確かめる物が無い
		want   int   // 使う番号
		probed []int // 確かめた番号
	}{
		{"free at once", 0, false, false, 1, []int{1}},
		{"taken twice", 2, false, false, 3, []int{1, 2, 3}},
		{"all taken", 9, false, false, 3, []int{1, 2, 3}},
		{"cannot ask", 0, true, false, 1, []int{1}},
		{"nothing to ask", 0, false, true, 1, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			next := 0
			pick := func() (int, error) { next++; return next, nil }
			var probed []int
			var free func(int) (bool, error)
			if !c.none {
				free = func(port int) (bool, error) {
					probed = append(probed, port)
					if c.fail {
						return false, errClosed
					}
					return port > c.taken, nil
				}
			}
			got, err := pickPort(pick, free, 3)
			if err != nil || got != c.want || !slices.Equal(probed, c.probed) {
				t.Fatalf("port %d, %v, probed %v; want %d, probed %v", got, err, probed, c.want, c.probed)
			}
		})
	}
}

// 画面からの頼みの本文には上限が在る（ペアリングしたホストの口も、ほかの口と同じく readJSON で読む）
func TestHostsRequestsRefuseTooLargeBodies(t *testing.T) {
	t.Parallel()
	s := newServer(t, nil)
	large := `{"host":"` + strings.Repeat("a", maxBody) + `"}`
	for _, path := range []string{"/api/hosts/held/drop", "/api/hosts/firewall"} {
		if code, _ := send(t, "POST", s.URL+path, large, nil); code != http.StatusBadRequest {
			t.Errorf("POST %s with a body over the limit = %d; want 400", path, code)
		}
	}
}
