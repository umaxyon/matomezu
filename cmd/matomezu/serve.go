package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/umaxyon/matomezu/internal/browser"
	"github.com/umaxyon/matomezu/internal/bundled"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/server"
	"github.com/umaxyon/matomezu/internal/storage"
	"github.com/umaxyon/matomezu/web"
)

// 起動の途中の常駐が待ち受けを始めるまで待つ時間（AI のプログラムがツールの呼び出しを切るまでの時間より短くする）
const startWait = 50 * time.Second

// 起動を待つ間に、常駐が答えるかを確かめる間
const startPoll = 100 * time.Millisecond

// 常駐の立て方（serve と start で共通）
type serverFlags struct {
	Port   *int     `help:"Port to listen on at 127.0.0.1. The vault keeps it for the next start (0 picks a free port and is not kept). Without it: the kept port, else 7230 (5300 for a development vault)."`
	Web    string   `help:"Serve the screen from this folder instead of the one built in." type:"existingdir"`
	Plugin []string `help:"Install the plugin in this developer project folder (with matomezu.json) when starting: copy it into the vault unless the copy is the same (a new copy is turned off). Repeat for more." type:"existingdir"`
}

func (f serverFlags) args() []string {
	var a []string
	if f.Port != nil {
		a = append(a, "--port", strconv.Itoa(*f.Port))
	}
	if f.Web != "" {
		a = append(a, "--web", f.Web)
	}
	for _, p := range f.Plugin {
		a = append(a, "--plugin", p)
	}
	return a
}

type serveCmd struct {
	serverFlags
}

type startCmd struct {
	serverFlags
	Open bool `help:"Open the screen and give the browser a screen cookie."`
}

type stopCmd struct{}

type openCmd struct{}

func openHome() (*home.Home, error) {
	dir, err := home.Dir()
	if err != nil {
		return nil, err
	}
	return home.Open(dir)
}

// listenOn は、この PC の中だけに開くポート port を開く
func listenOn(port int) (net.Listener, error) {
	ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if peer.PortTaken(err) {
		return nil, fmt.Errorf("port %d is in use (by another program or the server of another vault): choose another with --port", port)
	}
	return ln, err
}

func (c *serveCmd) Run() error {
	c.serverFlags = devHere(c.serverFlags)
	h, err := openHome()
	if err != nil {
		return err
	}
	lock, err := h.Lock()
	if err != nil {
		return err
	}
	defer lock.Unlock()
	if err := h.ClearTemp(); err != nil {
		fmt.Fprintln(os.Stderr, "temp:", err)
	}
	if err := h.EnsureTemp(); err != nil {
		return err
	}
	// 鍵を取ってから見る（matomezu use は鍵を持って counterpart.json を書く）
	if u, err := h.ReadCounterpart(); err != nil {
		return err
	} else if u != nil {
		return fmt.Errorf("this vault uses the server of %s: run matomezu use local first to run one here", counterpartName(*u))
	}
	go pruneBins()

	// データを読むのは時間がかかるので、ポートが使われていれば読む前に断る（開いておくのは、答えられるようになってから）
	port, err := listenPort(h, c.Port)
	if err != nil {
		return err
	}
	if free, err := listenOn(port); err != nil {
		return err
	} else if err := free.Close(); err != nil {
		return err
	}
	webFS, err := screen(c.Web)
	if err != nil {
		return err
	}
	db, err := databaseOf(h)
	if err != nil {
		return err
	}
	usualMemory := server.LeanMemory()
	defer usualMemory()
	// ホストのエンジンの用意はデータを読まないので、データベースを開く間に並べて行う
	newEngine := async(engine.New)
	store, dirty, err := openStore(h, db)
	if err != nil {
		return err
	}
	defer store.Close()
	if err := storage.PruneBackups(h.BackupsDir(), storage.KeepBeforeChange, storage.BackupBeforeForm); err != nil {
		fmt.Fprintln(os.Stderr, "backup:", err)
	}
	if err := storage.RemoveUnfinishedBackups(h.BackupsDir(), time.Now()); err != nil {
		fmt.Fprintln(os.Stderr, "backup:", err)
	}
	if err := storage.MakeBackupsPrivate(h.BackupsDir()); err != nil {
		fmt.Fprintln(os.Stderr, "backup:", err)
	}
	daily, err := storage.NewDailyBackups(store, func() storage.BackupPolicy { return backupPolicy(h) }, dirty)
	if err != nil {
		return err
	}
	// 書き込みのあった日に 1 回、データのバックアップを取る（利用者が毎日の分を止めていなければ）
	go func() {
		for now := time.Now(); ; now = <-time.After(backupCheckEvery) {
			if s, _ := h.ReadBackupSettings(); s.Daily == home.BackupDailyOff {
				continue
			}
			if err := daily.Tick(now); err != nil {
				fmt.Fprintln(os.Stderr, "backup:", err)
			}
		}
	}()
	eng, err := newEngine()
	if err != nil {
		return err
	}
	// 追加プラグインは、書庫を開く前に変換して渡す（立つときの確かめから、追加プラグインの物を機能台帳に入れて行う）。
	// 変換できないか台帳アセンブルで食い違う追加プラグインは外して立て、理由をログに残す（ほかのブックまで開けなくしない）
	// 外した物は常駐が覚え、設定画面の追加プラグインの行と AI の actions の warning に出す
	// 前に動いた常駐が、入れ替えか取り外しの途中で落ちていれば、先に片付ける
	if err := plugin.RestoreUnfinished(h.PluginsDir()); err != nil {
		fmt.Fprintln(os.Stderr, "plugin: could not put back what an unfinished install or uninstall left:", err)
	}
	// --plugin の物は、保管庫フォルダに写してから（入れる。中身が写した物と同じなら何もしない）、入れた物を読む
	reinstalled, dropped, settle := installFlagged(h.PluginsDir(), c.Plugin, eng.Modules(), eng.Builtin)
	installed, err := plugin.InstalledDirs(h.PluginsDir())
	if err != nil {
		return err
	}
	var added []*plugin.Bundle
	for _, dir := range installed {
		b, err := plugin.Build(dir, eng.Modules())
		if err != nil {
			fmt.Fprintf(os.Stderr, "plugin %s is not added: %v\n", dir, err)
			dropped = append(dropped, notBuilt{dir, err})
			continue
		}
		added = append(added, b)
	}
	hub, err := server.NewHubReinstalled(store, eng, reinstalled, added...)
	if err != nil {
		return err
	}
	settle()
	for _, d := range dropped {
		hub.NoteDropped(d.dir, d.err)
	}
	hub.SetPluginsDir(h.PluginsDir())
	hub.SetTempDir(h.TempDir())
	if err := hub.SetBundled(bundled.FS()); err != nil {
		return err
	}
	restored, err := h.ReadRestored()
	if err != nil {
		fmt.Fprintln(os.Stderr, "restore:", err)
	}
	hub.SetBuild(server.Build{Version: version, DataVersion: storage.DataVersion(), Web: server.WebPrint(webFS), Restored: restored.Mark})
	// リストアして立て直したら、参加中の AI に 1 度だけ知らせる
	if restored.Mark != "" && !restored.Told {
		hub.TellRestored(restored.At)
		if err := noteRestoredDepartures(hub, restored, h.TempDir()); err != nil {
			fmt.Fprintln(os.Stderr, "restore: could not find the AIs the restored data does not have:", err)
		}
		if err := h.RestoredTold(); err != nil {
			fmt.Fprintln(os.Stderr, "restore:", err)
		}
	}
	hub.SetCommand(typedName("matomezu"))
	var programs []server.AIProgram
	for _, p := range aiInstalls(typedName) {
		programs = append(programs, server.AIProgram{ID: p.name, Title: p.title, Command: p.command, AsksHookTrust: p.asksHookTrust, TrustTip: p.trustTip, Tips: p.tips, Open: p.open})
	}
	hub.SetAIPrograms(programs)
	hub.SetBackups(server.Backups{
		Database:   db.Shown(),
		Dir:        h.BackupsDir,
		DefaultDir: h.DefaultBackupsDir(),
		Take:       daily.TakeNow,
		Settings:   func() (server.BackupSettings, error) { return backupSettings(h) },
		Configure:  func(s server.BackupSettings) error { return configureBackups(h, s) },
		Restore:    func(path string) error { return runRestore(h, path) },
	})
	// 新しい版を、立ったときと 1 日ごとに確かめる（利用者の設定が許せば。開発の版は確かめない）
	if version == devVersion {
		hub.SetUpdateCheck(version, nil)
	} else {
		hub.SetUpdateCheck(version, latestFor(version))
		if canRunUpdate() {
			hub.SetUpdateRun(server.UpdateRun{
				Run: func() error { return runUpdate(h) },
				Log: func() (string, error) { return updateLog(h) },
			})
		}
		go func() {
			hub.CheckUpdateIfOn(context.Background())
			for range time.Tick(updateCheckEvery) {
				hub.CheckUpdateIfOn(context.Background())
			}
		}()
	}
	// 期限の過ぎたアノテーションを、時間で消す
	go func() {
		for now := range time.Tick(server.ExpireEvery) {
			if err := hub.Expire(now); err != nil {
				fmt.Fprintln(os.Stderr, "expire:", err)
			}
		}
	}()
	// 作業中のまま動かない参加者（停滞）を確かめ、窓とその AI に知らせる
	go func() {
		for now := range time.Tick(server.StallCheckEvery) {
			if err := hub.CheckStalls(now); err != nil {
				fmt.Fprintln(os.Stderr, "stalls:", err)
			}
		}
	}()
	// セッションが終わった要求を消す
	go func() {
		for range time.Tick(server.ParticipantSweepEvery) {
			if err := hub.SweepParticipants(); err != nil {
				fmt.Fprintln(os.Stderr, "participants:", err)
			}
		}
	}()
	loopback := loopbackOnly()
	if loopback {
		fmt.Fprintln(os.Stderr, loopbackOnlyEnv+": the host entrance and the LAN screen are not opened")
	} else {
		if err := setHost(hub, h); err != nil {
			return err
		}
		defer hub.CloseHostEntrance()
	}
	ln, err := listenOn(port)
	if err != nil {
		return err
	}
	if err := keepPort(h, c.Port); err != nil {
		return err
	}
	token, err := home.NewToken()
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	url := "http://" + ln.Addr().String() + "/"
	keys, err := h.ReadCookieKeys()
	if err != nil {
		return err
	}
	cookieKeys := make([]server.CookieKey, len(keys))
	for i, k := range keys {
		cookieKeys[i] = server.CookieKey{Hash: k.Hash, Used: k.Used, Role: server.CookieRole(k.Role), Browser: k.Browser, OS: k.OS, From: k.From, Added: k.Added}
	}
	saveCookieKeys := func(ks []server.CookieKey) error {
		out := make([]home.CookieKey, len(ks))
		for i, k := range ks {
			out[i] = home.CookieKey{Hash: k.Hash, Used: k.Used, Role: string(k.Role), Browser: k.Browser, OS: k.OS, From: k.From, Added: k.Added}
		}
		return h.WriteCookieKeys(out)
	}
	handler := server.Handler(server.Options{
		Web: webFS, Token: token, Version: version, Stop: stop, Hub: hub,
		URL: url, Open: browser.Open, Shoot: shootPage, SameOSUser: server.SameOSUser(browser.OnWSL()), Cookies: server.NewScreenCookies(cookieKeys, saveCookieKeys),
	})
	if !loopback {
		if err := setLANScreen(hub, h, handler); err != nil {
			return err
		}
	}
	unsent := &unsentConns{}
	srv := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second, ConnState: unsent.follow}
	srv.RegisterOnShutdown(hub.CloseAll)
	srv.RegisterOnShutdown(unsent.close)
	if err := h.WriteServer(home.Server{URL: url, Token: token, PID: os.Getpid(), Version: version, Engine: engine.Print()}); err != nil {
		return err
	}
	defer h.RemoveServer()
	usualMemory()
	fmt.Println(url)

	done := make(chan error, 1)
	go func() { done <- srv.Serve(ln) }()
	var lostErr error
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
	case <-lostOf(store):
		// データベースとのつながりが切れたら止まる（つながるようになったら、利用者が起動し直す）
		lostErr = fmt.Errorf("lost the connection to the database %s: the server stopped", db)
		fmt.Fprintln(os.Stderr, lostErr)
	}
	shut, cancel := context.WithTimeout(context.Background(), shutdownWait)
	defer cancel()
	if err := srv.Shutdown(shut); err != nil {
		return err
	}
	return lostErr
}

// async は f を裏で始め、終わるのを待って答えを返す関数を返す
func async[T any](f func() (T, error)) func() (T, error) {
	type result struct {
		v   T
		err error
	}
	done := make(chan result, 1)
	go func() {
		v, err := f()
		done <- result{v, err}
	}()
	return func() (T, error) {
		r := <-done
		return r.v, r.err
	}
}

// screen は配る画面。--web があればそのフォルダ、無ければ埋め込んだもの
func screen(dir string) (fs.FS, error) {
	if dir != "" {
		return os.DirFS(dir), nil
	}
	if f, ok := web.Embedded(); ok {
		return f, nil
	}
	return nil, errors.New("this build has no screen built in: pass --web <folder>")
}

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

// listenPort は、常駐が待つポート: 選んだ物 chosen（nil は選んでいない）、無ければ保管庫が覚えた物、無ければ既定（開発の保管庫 .dev-home は devPort、ほかは DefaultPort）
func listenPort(h *home.Home, chosen *int) (int, error) {
	if chosen != nil {
		return *chosen, nil
	}
	kept, err := h.ReadPort()
	if err != nil || kept != 0 {
		return kept, err
	}
	if filepath.Base(h.Dir) == devHomeDir {
		return devPort, nil
	}
	return DefaultPort, nil
}

// keepPort は、待ち受けを始めた常駐のポートを、利用者が選んだ物 chosen なら保管庫に覚える（選んでいない・0 は覚えない）
func keepPort(h *home.Home, chosen *int) error {
	if chosen == nil || *chosen == 0 {
		return nil
	}
	return h.WritePort(*chosen)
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

// shootPage は、見えない形で起こしたブラウザに url を描かせて撮る（AI に頼まれてページを描く。見つからなければ server.ErrNoBrowser を包む）
func shootPage(ctx context.Context, url string, width, height int) ([]byte, error) {
	png, err := browser.Shoot(ctx, url, width, height)
	if errors.Is(err, browser.ErrNoHeadless) {
		return nil, fmt.Errorf("%w: %v", server.ErrNoBrowser, err)
	}
	return png, err
}

// backupCheckEvery は、毎日の分のバックアップを取るかを見る間（日が変わって最初に見たときに取る）
const backupCheckEvery = time.Hour

// backupPolicy は、保管庫 h のバックアップの置き場と設定（設定のファイルが読めなければ既定で取り、訳を出す）
func backupPolicy(h *home.Home) storage.BackupPolicy {
	s, err := h.ReadBackupSettings()
	if err != nil {
		fmt.Fprintln(os.Stderr, "backup:", err)
	}
	return storage.BackupPolicy{Dir: h.BackupsDir(), Keep: s.Keep}
}

// backupSettings は、保管庫 h のバックアップの設定を、server の口に渡す形で
func backupSettings(h *home.Home) (server.BackupSettings, error) {
	s, err := h.ReadBackupSettings()
	daily := server.BackupDailyOn
	if s.Daily == home.BackupDailyOff {
		daily = server.BackupDailyOff
	}
	return server.BackupSettings{Daily: daily, Keep: s.Keep, Dir: s.Dir}, err
}

// configureBackups は、設定 s（変えない項目も入った全部）を保管庫 h に書く。置き場（空なら既定）に書けなければ断り、何も変えない
func configureBackups(h *home.Home, s server.BackupSettings) error {
	dir := s.Dir
	if dir == "" {
		dir = h.DefaultBackupsDir()
	}
	if err := storage.CheckBackupsDir(dir); err != nil {
		return err
	}
	daily := home.BackupDailyOn
	if s.Daily == server.BackupDailyOff {
		daily = home.BackupDailyOff
	}
	return h.WriteBackupSettings(home.BackupSettings{Daily: daily, Keep: s.Keep, Dir: s.Dir})
}

// noteRestoredDepartures は、リストアの前のデータ（印 r の Before）の写しを開き、そのとき参加していて、リストアしたデータに無い AI を、
// 外れた参加者として常駐に記録させる（その会話に 1 度だけ伝える）。前のデータのバックアップには書かない
func noteRestoredDepartures(hub *server.Hub, r home.Restored, tempDir string) error {
	if r.Before == "" {
		return nil
	}
	copied, drop, err := storage.CopyDataTemp(r.Before, tempDir, "matomezu-restored-")
	if err != nil {
		return err
	}
	defer drop()
	before, err := storage.OpenSQLite(copied)
	if err != nil {
		return err
	}
	defer before.Close()
	return hub.NoteRestoredDepartures(before, r.At)
}

// notBuilt は、立つときに変換できずに外した追加プラグインのフォルダと訳
type notBuilt struct {
	dir string
	err error
}

// installFlagged は、--plugin の開発者プロジェクト dirs を、保管庫フォルダ root に順に写す（インストールと同じく確かめ、だめなら前の写しを残す）。
// 中身が写した物と同じなら何もしない。同じ id を名乗る 2 つ目からは写さない。返すのは写し直した物の id と、写せなかった物と、
// 写し直した物を無効に戻したあとに呼ぶ、入れ替えの終わり（その前に落ちたら、次に立つときに前の写しに戻る。新しいコードを有効のまま動かさない）
func installFlagged(root string, dirs []string, modules plugin.Modules, builtin func(id string) bool) (reinstalled []string, dropped []notBuilt, settle func()) {
	seen := map[string]bool{}
	var finish []func()
	for _, dir := range dirs {
		id := plugin.ManifestID(dir)
		if id != "" && seen[id] {
			fmt.Fprintf(os.Stderr, "plugin %s is not added: another --plugin adds %s\n", dir, id)
			continue
		}
		seen[id] = true
		if id != "" {
			if to, err := plugin.InstallDir(root, id); err == nil {
				if same, err := plugin.SameProject(dir, to); err == nil && same {
					continue
				}
			}
		}
		abs, _ := filepath.Abs(dir)
		b, _, done, err := plugin.InstallProject(root, dir, "", plugin.Origin{Kind: plugin.OriginPath, Path: abs}, modules, builtin)
		if err != nil {
			fmt.Fprintf(os.Stderr, "plugin %s is not added: %v\n", dir, err)
			dropped = append(dropped, notBuilt{dir, err})
			continue
		}
		finish = append(finish, done)
		reinstalled = append(reinstalled, b.Manifest.ID)
	}
	return reinstalled, dropped, func() {
		for _, done := range finish {
			done()
		}
	}
}
