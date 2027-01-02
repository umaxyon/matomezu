package main

// 常駐を探す・裏に立てる・止める（matomezu start・stop と、常駐を使うほかのコマンド）。常駐そのものは serve.go

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/home"
)

// 起動の途中の常駐が待ち受けを始めるまで待つ時間（AI のプログラムがツールの呼び出しを切るまでの時間より短くする）
const startWait = 50 * time.Second

// 起動を待つ間に、常駐が答えるかを確かめる間
const startPoll = 100 * time.Millisecond

type startCmd struct {
	serverFlags
	Open bool `help:"Open the screen and give the browser a screen cookie."`
}

type stopCmd struct{}

func (c *startCmd) Run() error {
	f := devHere(c.serverFlags)
	h, err := openHome()
	if err != nil {
		return err
	}
	s, err := ensure(h, f)
	if err != nil {
		return err
	}
	fmt.Println(s.URL)
	tellResident(os.Stderr, h, s)
	if c.Open {
		return openBrowser(s)
	}
	// 画面 cookie の無いブラウザは、この URL を開いても断られる（URL は標準出力のまま、案内は標準エラーへ）
	fmt.Fprintln(os.Stderr, "Run matomezu open to give your browser access to the screen.")
	return nil
}

// ensure は、立っている常駐のつなぎ方を返す。立っていなければ f で裏に立て、答えるまで待つ。
// f がポートを選んでいて、立っている常駐が別のポートで待っていれば断る（止めて立て直すと、開いている画面と AI のつながりが切れる）。
// 保管庫が相手の常駐を使うと覚えていれば、その常駐（ensureCounterpart。ポートの決まりは同じで、ほかの f は立てるときだけ使うので見ない）
func ensure(h *home.Home, f serverFlags) (*home.Server, error) {
	if u, err := h.ReadCounterpart(); err != nil {
		return nil, err
	} else if u != nil {
		s, err := ensureCounterpart(u)
		return onPort(s, err, u.Vault, f)
	}
	if s, err := localRunning(h); err == nil && s != nil && olderServer(s.Version) {
		// 今入っている版より古い常駐は、止めて今の版で立て直す（古くする向きには入れ替えない）
		if err := stopLocal(h, s); err != nil {
			return nil, err
		}
	} else if err != nil || s != nil {
		return onPort(s, err, h.Dir, f)
	}
	deadline := time.Now().Add(startWait)
	// 鍵を持つのに答えない常駐は、ほかのプロセスが起動した途中の物か、止まる途中の物なので、起動せずに待つ
	s, err := waitWhileLocked(h, deadline)
	if err == nil && s == nil {
		s, err = startServer(h, f, deadline)
	}
	return onPort(s, err, h.Dir, f)
}

// onPort は、保管庫 vault の立っている常駐 s（と、それを得たときの err）を、f の選んだポートと違うポートで待っていれば断って返す
func onPort(s *home.Server, err error, vault string, f serverFlags) (*home.Server, error) {
	if err == nil && f.Port != nil && *f.Port != 0 && serverPort(s) != *f.Port {
		return nil, fmt.Errorf("the server of %s is running at %s: stop it first (matomezu stop) to use port %d", vault, s.URL, *f.Port)
	}
	return s, err
}

// waitWhileLocked は、ほかの常駐が鍵を持つ間、答えるまで deadline まで待つ。鍵が空けば nil
func waitWhileLocked(h *home.Home, deadline time.Time) (*home.Server, error) {
	for {
		if s, err := localRunning(h); err != nil || s != nil {
			return s, err
		}
		if up, err := h.Running(); err != nil || !up {
			return nil, err
		}
		if time.Now().After(deadline) {
			return nil, stillStarting(h)
		}
		time.Sleep(startPoll)
	}
}

// startServer は、常駐を f で裏に立て、答えるまで deadline まで待つ
func startServer(h *home.Home, f serverFlags, deadline time.Time) (*home.Server, error) {
	exe, err := serveExe()
	if err != nil {
		return nil, err
	}
	log, err := os.OpenFile(h.LogPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return nil, err
	}
	defer log.Close()
	info, err := log.Stat()
	if err != nil {
		return nil, err
	}
	from := info.Size()
	cmd := exec.Command(exe, append([]string{"serve"}, f.args()...)...)
	cmd.Stdout, cmd.Stderr = log, log
	cmd.SysProcAttr = detached()
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()

	for time.Now().Before(deadline) {
		select {
		case <-exited:
			// 同時に起動した別のプロセスの常駐が先に鍵を取っていれば、それが答えるのを待って使う
			if s, err := waitWhileLocked(h, deadline); err != nil || s != nil {
				return s, err
			}
			why := lastLogLine(h.LogPath(), from)
			if err := unreachable(h, why); err != nil {
				return nil, err
			}
			if why != "" {
				return nil, fmt.Errorf("the server stopped while starting: %s (log: %s)", why, h.LogPath())
			}
			return nil, fmt.Errorf("the server stopped while starting: see %s", h.LogPath())
		case <-time.After(startPoll):
		}
		if s, _ := localRunning(h); s != nil {
			return s, nil
		}
	}
	return nil, stillStarting(h)
}

// unreachable は、起動した常駐が、ほかの常駐がすでに立っているという訳 why で止まったのに、その常駐につながらないときの error（ほかは nil）。
// その常駐は、確かめる間に止まったのかもしれない（server.json が残っていれば、止まっていてもつながらない）
func unreachable(h *home.Home, why string) error {
	if why != home.ErrRunning.Error() {
		return nil
	}
	if err := pingWritten(h); err != nil {
		return fmt.Errorf("another matomezu server was running, but this program could not reach it (%w): try again in a moment%s (log: %s)", err, sandboxHint(err), h.LogPath())
	}
	return nil
}

// sandboxHint は、常駐を呼んだ誤り err が、答えを受ける前の物（つながらないなど）なら添える案内（常駐が答えて断ったなら空）。
// AI のプログラムの制限の中では、立っている常駐に届かないことがある
func sandboxHint(err error) string {
	var unanswered *url.Error
	if !errors.As(err, &unanswered) {
		return ""
	}
	return ", or, if an AI program runs this in a sandbox, run it outside the sandbox"
}

// pingWritten は、server.json に書かれた常駐が答えない訳（答えたか、書かれていなければ nil）
func pingWritten(h *home.Home) error {
	s, err := h.ReadServer()
	if err != nil || s == nil {
		return nil
	}
	_, err = call(s, http.MethodGet, "api/ping")
	return err
}

// stillStarting は、待っても常駐が答えなかったときの error。つなぎ方が書かれていれば、もう 1 度確かめて、断られたか、つながらない訳を添える
// （待つ間は、断られても諦めない: 落ちた常駐の server.json が残っていると、起動の途中でも 401 などが返る）
func stillStarting(h *home.Home) error {
	if err := pingWritten(h); err != nil {
		return fmt.Errorf("the server was not ready after %s (%w): try again in a moment%s (log: %s)", startWait, err, sandboxHint(err), h.LogPath())
	}
	return fmt.Errorf("the server is still starting after %s: try again in a moment (log: %s)", startWait, h.LogPath())
}

// serverPort は、立っている常駐 s が待つポート（読めなければ 0）
func serverPort(s *home.Server) int {
	u, err := url.Parse(s.URL)
	if err != nil {
		return 0
	}
	port, _ := strconv.Atoi(u.Port())
	return port
}

// lastLogLine は、ファイル path の from バイト目より後ろに書かれた、空でない最後の行（頭の「error: 」は外す。読めなければ空）
func lastLogLine(path string, from int64) string {
	b, err := os.ReadFile(path)
	if err != nil || int64(len(b)) < from {
		return ""
	}
	lines := strings.Split(strings.TrimSpace(string(b[from:])), "\n")
	return strings.TrimPrefix(strings.TrimSpace(lines[len(lines)-1]), "error: ")
}

// running は、立っていて答える常駐のつなぎ方。立っていなければ nil。保管庫が相手の常駐を使うと覚えていれば、その常駐
func running(h *home.Home) (*home.Server, error) {
	if u, err := h.ReadCounterpart(); err != nil {
		return nil, err
	} else if u != nil {
		return counterpartRunning(u)
	}
	return localRunning(h)
}

// residentDir は、保管庫 h が使う常駐の保管庫フォルダ（相手の常駐を使うと覚えていれば、その保管庫の、ここから見た場所）
func residentDir(h *home.Home) string {
	if u, _ := h.ReadCounterpart(); u != nil {
		return u.Vault
	}
	return h.Dir
}

// tellResident は、start と open が、使う常駐 s の保管庫フォルダと、この OS の常駐の方が新しければその知らせを out に出す（相手の OS の常駐の版の違いは versionNote が知らせる）
func tellResident(out io.Writer, h *home.Home, s *home.Server) {
	fmt.Fprintln(out, "vault:", residentDir(h))
	if u, err := h.ReadCounterpart(); err != nil || u != nil {
		return
	}
	if note := newerServerNote(s.Version); note != "" {
		fmt.Fprintln(out, note)
	}
}

// localRunning は、この保管庫の常駐が立っていて答えるなら、そのつなぎ方（鍵を持つ常駐の server.json）
func localRunning(h *home.Home) (*home.Server, error) {
	up, err := h.Running()
	if err != nil || !up {
		return nil, err
	}
	s, err := h.ReadServer()
	if err != nil || s == nil {
		return nil, err
	}
	if _, err := call(s, http.MethodGet, "api/ping"); err != nil {
		return nil, nil
	}
	return s, nil
}

// standingServer は、立っているはずの常駐のつなぎ方（立っていなければ nil）と、このマシンで立っていると確かめられたか（here。相手の OS の常駐は確かめられない）。答えるかは確かめない
// （running と違い、立っているのに答えない常駐を、立っていないとは見ない。見ると、内蔵ブラウザのツールが守られないまま動く）
func standingServer(h *home.Home) (s *home.Server, here bool, err error) {
	if u, err := h.ReadCounterpart(); err != nil {
		return nil, false, err
	} else if u != nil {
		s, err := (&home.Home{Dir: u.Vault}).ReadServer()
		return s, false, err
	}
	if up, err := h.Running(); err != nil || !up {
		return nil, false, err
	}
	s, err = h.ReadServer()
	return s, true, err
}

func (c *stopCmd) Run() error {
	useDevHere()
	h, err := openHome()
	if err != nil {
		return err
	}
	s, err := running(h)
	if err != nil {
		return err
	}
	if s == nil {
		fmt.Fprintln(os.Stderr, "no server is running for", residentDir(h))
		return nil
	}
	fmt.Fprintln(os.Stderr, "stopping the server of", residentDir(h))
	return stopServer(h, s)
}

// stopServer は、保管庫 h が使う立っている常駐 s を止め、止まるまで待つ（相手の常駐を使うと覚えていれば、答えなくなるまで）
func stopServer(h *home.Home, s *home.Server) error {
	u, err := h.ReadCounterpart()
	if err != nil {
		return err
	}
	if u == nil {
		return stopLocal(h, s)
	}
	if _, err := call(s, http.MethodPost, "api/stop"); err != nil {
		return err
	}
	return waitStopped(stopWait, func() (bool, error) {
		up, err := counterpartRunning(u)
		return up != nil, err
	})
}

// stopLocal は、この保管庫の立っている常駐 s を止め、鍵が空くまで待つ
func stopLocal(h *home.Home, s *home.Server) error {
	if _, err := call(s, http.MethodPost, "api/stop"); err != nil {
		return err
	}
	return waitStopped(stopWait, h.Running)
}
