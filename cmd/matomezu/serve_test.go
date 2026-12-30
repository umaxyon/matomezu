package main

import (
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/alecthomas/kong"
	"github.com/umaxyon/matomezu/internal/home"
)

// --port は、付けなければ「選んでいない」（nil）、付ければ 0 も選んだ値
func TestPortFlag(t *testing.T) {
	for _, c := range []struct {
		args []string
		want string
	}{
		{[]string{"start"}, "none"},
		{[]string{"start", "--port", "5301"}, "5301"},
		{[]string{"serve", "--port", "0"}, "0"},
	} {
		var cl cli
		p, err := kong.New(&cl, cliOptions()...)
		if err != nil {
			t.Fatal(err)
		}
		ctx, err := p.Parse(c.args)
		if err != nil {
			t.Fatal(err)
		}
		f := cl.Start.serverFlags
		if ctx.Command() == "serve" {
			f = cl.Serve.serverFlags
		}
		got := "none"
		if f.Port != nil {
			got = strings.Join(f.args(), " ")
			got = strings.TrimPrefix(got, "--port ")
		}
		if got != c.want {
			t.Errorf("%v: port %q, want %q", c.args, got, c.want)
		}
	}
}

func openTestHome(t *testing.T, dir string) *home.Home {
	t.Helper()
	h, err := home.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return h
}

// 待つポートは、選んだ物 → 保管庫が覚えた物 → 既定（開発の保管庫 .dev-home は 5300、ほかは 7230）の順
func TestListenPortOrder(t *testing.T) {
	user := openTestHome(t, filepath.Join(t.TempDir(), "matomezu"))
	dev := openTestHome(t, filepath.Join(t.TempDir(), devHomeDir))
	port := func(h *home.Home, chosen *int) int {
		t.Helper()
		p, err := listenPort(h, chosen)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	if got := port(user, nil); got != DefaultPort {
		t.Errorf("user vault default = %d", got)
	}
	if got := port(dev, nil); got != devPort {
		t.Errorf("development vault default = %d", got)
	}
	if err := dev.WritePort(5301); err != nil {
		t.Fatal(err)
	}
	if got := port(dev, nil); got != 5301 {
		t.Errorf("kept = %d, want 5301", got)
	}
	chosen := 5302
	if got := port(dev, &chosen); got != 5302 {
		t.Errorf("chosen = %d, want 5302", got)
	}
}

// ほかが使っているポートを選ぶと、データを開く前に、使用中と言って断り、そのポートは覚えない
func TestServeRefusesAPortInUse(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	busy := l.Addr().(*net.TCPAddr).Port
	dir := filepath.Join(t.TempDir(), "vault")
	t.Setenv(home.EnvHome, dir)
	c := serveCmd{serverFlags{Port: &busy, Web: t.TempDir()}}
	err = c.Run()
	if err == nil || !strings.Contains(err.Error(), "is in use") || !strings.Contains(err.Error(), "--port") {
		t.Fatalf("err = %v", err)
	}
	if kept, err := openTestHome(t, dir).ReadPort(); err != nil || kept != 0 {
		t.Errorf("kept %d, %v: a port that could not be used is not kept", kept, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "data.db")); !os.IsNotExist(err) {
		t.Errorf("data.db: %v: a port in use is refused before the data is opened", err)
	}
}

// 立っている常駐と別のポートを選んだら断る（止めて立て直さない）。同じポート・選ばないなら、立っている常駐を使う
func TestEnsureRefusesAnotherPortWhileRunning(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{}`)) }))
	defer ts.Close()
	h := openTestHome(t, t.TempDir())
	lock, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Unlock()
	if err := h.WriteServer(home.Server{URL: ts.URL + "/", Token: "t"}); err != nil {
		t.Fatal(err)
	}
	same := serverPort(&home.Server{URL: ts.URL + "/"})
	other := same + 1
	if _, err := ensure(h, serverFlags{Port: &other}); err == nil || !strings.Contains(err.Error(), "stop it first") || !strings.Contains(err.Error(), h.Dir) {
		t.Fatalf("another port: %v", err)
	}
	for _, f := range []serverFlags{{Port: &same}, {}} {
		if s, err := ensure(h, f); err != nil || s == nil {
			t.Errorf("%v: %v, %v", f.args(), s, err)
		}
	}
}

// ほかのプロセスが起動した常駐がまだ答えないときは、断らずに答えるまで待って、それを使う
func TestEnsureWaitsForAServerThatIsStarting(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{}`)) }))
	defer ts.Close()
	h := openTestHome(t, t.TempDir())
	lock, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Unlock()
	wrote := make(chan error, 1)
	time.AfterFunc(500*time.Millisecond, func() { wrote <- h.WriteServer(home.Server{URL: ts.URL + "/", Token: "t"}) })
	// 待った常駐も、選んだポートと違えば断る
	other := serverPort(&home.Server{URL: ts.URL + "/"}) + 1
	refused := make(chan error, 1)
	go func() {
		_, err := ensure(h, serverFlags{Port: &other})
		refused <- err
	}()
	s, err := ensure(h, serverFlags{})
	if err != nil || s == nil || s.URL != ts.URL+"/" {
		t.Fatalf("ensure = %+v, %v", s, err)
	}
	if err := <-refused; err == nil || !strings.Contains(err.Error(), "stop it first") {
		t.Errorf("another port: %v", err)
	}
	if err := <-wrote; err != nil {
		t.Fatal(err)
	}
}

// 起動の途中のまま待つ時間を過ぎたら、起動に失敗したとは言わずに、まだ起動の途中だと言う。鍵が空いたら待つのをやめる
func TestWaitWhileLocked(t *testing.T) {
	h := openTestHome(t, t.TempDir())
	lock, err := h.Lock()
	if err != nil {
		t.Fatal(err)
	}
	if s, err := waitWhileLocked(h, time.Now()); s != nil || err == nil || !strings.Contains(err.Error(), "still starting") {
		t.Fatalf("while locked = %+v, %v", s, err)
	}
	// つなぎ方があるのに断られたままなら、起動の途中とは言わず、最後の答えを添える
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) }))
	defer ts.Close()
	if err := h.WriteServer(home.Server{URL: ts.URL + "/", Token: "t"}); err != nil {
		t.Fatal(err)
	}
	if s, err := waitWhileLocked(h, time.Now()); s != nil || err == nil || !strings.Contains(err.Error(), "401") || strings.Contains(err.Error(), "still starting") || strings.Contains(err.Error(), "sandbox") {
		t.Fatalf("while refused = %+v, %v", s, err)
	}
	// つながらないままなら、つながらない訳と、制限の外で流す案内を添える
	closed := closedServer(t)
	if err := h.WriteServer(*closed); err != nil {
		t.Fatal(err)
	}
	if s, err := waitWhileLocked(h, time.Now()); s != nil || err == nil || !strings.Contains(err.Error(), strings.TrimSuffix(closed.URL, "/")) || !strings.Contains(err.Error(), "outside the sandbox") {
		t.Fatalf("while unreachable = %+v, %v", s, err)
	}
	time.AfterFunc(300*time.Millisecond, func() { lock.Unlock() })
	if s, err := waitWhileLocked(h, time.Now().Add(10*time.Second)); s != nil || err != nil {
		t.Fatalf("after unlocking = %+v, %v", s, err)
	}
}

// 立ち上げの失敗に出す理由は、今回書かれた分の最後の行（頭の error: は外す）
func TestLastLineOfThisStart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "server.log")
	old := "error: an old failure\n"
	if err := os.WriteFile(path, []byte(old+"starting\nerror: port 7230 is in use\n\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := lastLogLine(path, int64(len(old))); got != "port 7230 is in use" {
		t.Errorf("got %q", got)
	}
	if got := lastLogLine(path, 1<<20); got != "" {
		t.Errorf("past the end = %q", got)
	}
}

// 覚えるのは利用者が選んだポートだけ（選んでいない・0 は覚えない）
func TestKeepPortOnlyWhenChosen(t *testing.T) {
	h := openTestHome(t, t.TempDir())
	zero, chosen := 0, 5301
	for _, p := range []*int{nil, &zero} {
		if err := keepPort(h, p); err != nil {
			t.Fatal(err)
		}
		if kept, _ := h.ReadPort(); kept != 0 {
			t.Fatalf("kept %d", kept)
		}
	}
	if err := keepPort(h, &chosen); err != nil {
		t.Fatal(err)
	}
	if kept, _ := h.ReadPort(); kept != 5301 {
		t.Errorf("kept %d, want 5301", kept)
	}
}

func TestServeExeIsTheInstalledOneForReleasedBuilds(t *testing.T) {
	h := t.TempDir()
	t.Setenv("HOME", h)
	t.Setenv("USERPROFILE", h)
	own, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(h, ".matomezu", "bin")
	newer := filepath.Join(dir, "2.0.0", "matomezu")
	if err := os.MkdirAll(filepath.Dir(newer), 0o700); err != nil {
		t.Fatal(err)
	}
	mark := `{"version":"2.0.0","exe":` + strconv.Quote(newer) + `}`
	if err := os.WriteFile(filepath.Join(dir, home.InstalledName), []byte(mark), 0o600); err != nil {
		t.Fatal(err)
	}
	was := version
	t.Cleanup(func() { version = was })
	cases := []struct {
		name, version string
		exists        bool
		want          string
	}{
		{"released, the installed one exists", "1.0.0", true, newer},
		{"released, the installed one is gone", "1.0.0", false, own},
		{"development build", devVersion, true, own},
	}
	for _, c := range cases {
		_ = os.Remove(newer)
		if c.exists {
			if err := os.WriteFile(newer, nil, 0o700); err != nil {
				t.Fatal(err)
			}
		}
		version = c.version
		if got, err := serveExe(); err != nil || got != c.want {
			t.Errorf("%s: serveExe() = %q, %v; want %q", c.name, got, err, c.want)
		}
	}
}

// loopbackOnly は、MATOMEZU_LOOPBACK_ONLY が 1 のときだけ真
func TestLoopbackOnly(t *testing.T) {
	for v, want := range map[string]bool{"1": true, "": false, "0": false} {
		t.Setenv(loopbackOnlyEnv, v)
		if got := loopbackOnly(); got != want {
			t.Errorf("%s=%q: loopbackOnly() = %v, want %v", loopbackOnlyEnv, v, got, want)
		}
	}
}

// 立っている常駐につながらず、起動も断られたら、立っているとだけ言わずに、つながらない訳を添える
func TestUnreachableTellsWhy(t *testing.T) {
	h := openTestHome(t, t.TempDir())
	running := home.ErrRunning.Error()
	if err := unreachable(h, running); err != nil {
		t.Errorf("no server.json: %v", err)
	}
	s := closedServer(t)
	if err := h.WriteServer(*s); err != nil {
		t.Fatal(err)
	}
	if err := unreachable(h, running); err == nil || !strings.Contains(err.Error(), "could not reach it") || !strings.Contains(err.Error(), strings.TrimSuffix(s.URL, "/")) {
		t.Errorf("closed server: %v", err)
	}
	if err := unreachable(h, "another reason"); err != nil {
		t.Errorf("another reason: %v", err)
	}
}
