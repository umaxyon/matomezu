package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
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
