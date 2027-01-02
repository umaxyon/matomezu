package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofrs/flock"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/process"
)

type pluginCmd struct {
	Install pluginInstallCmd `cmd:"" help:"Add matomezu to every AI program found on this computer, or update it there."`
	Enable  pluginEnableCmd  `cmd:"" help:"Enable the installed matomezu plugin."`
	Disable pluginDisableCmd `cmd:"" help:"Disable the installed matomezu plugin."`
	Remove  pluginRemoveCmd  `cmd:"" help:"Remove the plugins and stop the server before uninstalling matomezu."`
}

type pluginInstallCmd struct {
	AI string `arg:"" optional:"" help:"Only this AI program: ${installableAIs} (every AI found when omitted)."`
	// Updating は、入っている部品を新しくし、初めて見つけた AI にも入れる（matomezu update が付ける）
	Updating bool `hidden:"" help:"Update what is installed and add matomezu to the AI programs found for the first time (for matomezu update)."`
}

func (c *pluginInstallCmd) Run() error {
	if c.AI == "" {
		return installAll(c.Updating)
	}
	ai, ok := aiClientNamed(c.AI)
	if !ok {
		return fmt.Errorf("unknown AI program %q (%s)", c.AI, aiClientNames(installable))
	}
	return withPluginLock(func() error { return installOne(ai) })
}

// installOne は、AI のプログラム ai と、そのデスクトップアプリのうち、在る物に部品を入れる（片方を断っても、もう片方は入れる）
func installOne(ai aiClient) error {
	targets := []aiTarget{programTarget(ai)}
	app := appOf(ai)
	if app != nil {
		targets = append(targets, appTarget(ai, app))
	}
	return putFound(targets, func(t aiTarget, s partSight) error {
		return recordPut(t.name, s != sightMissing && s != sightUnread, t.put(false), byUser, recordPlugins)
	})
}

// putFound は、入れる先 targets のうち、在る物に put で入れる。1 つも無ければ、初めの物に入れて、無い訳を返させる
func putFound(targets []aiTarget, put func(aiTarget, partSight) error) error {
	var failures []error
	found := false
	for _, t := range targets {
		if s, _ := t.sight(); s != sightNoAI {
			found = true
			failures = append(failures, put(t, s))
		}
	}
	if !found {
		return targets[0].put(false)
	}
	return errors.Join(failures...)
}

type pluginTarget struct {
	AI string `arg:"" optional:"" help:"The AI program (all installed plugins when omitted)."`
}

type pluginEnableCmd struct{ pluginTarget }
type pluginDisableCmd struct{ pluginTarget }

func (c *pluginEnableCmd) Run() error {
	return withPluginLock(func() error { return c.change(true) })
}

func (c *pluginDisableCmd) Run() error {
	return withPluginLock(func() error { return c.change(false) })
}

// withPluginLock は、同じ保管庫からのプラグインの登録・更新・設定変更を順に行う。
func withPluginLock(run func() error) error {
	h, err := openHome()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	lock := flock.New(filepath.Join(h.Dir, "client-plugins.lock"))
	locked, err := lock.TryLockContext(ctx, 100*time.Millisecond)
	if err != nil {
		return fmt.Errorf("locking the matomezu plugin settings: %w", err)
	}
	if !locked {
		return fmt.Errorf("could not lock the matomezu plugin settings")
	}
	defer lock.Unlock()
	return run()
}

func (c pluginTarget) change(enabled bool) error {
	var targets []aiClient
	if c.AI == "" {
		for _, ai := range aiClients {
			if withPlugin(ai) {
				targets = append(targets, ai)
			}
		}
	} else {
		if _, err := aiPluginFor(c.AI); err != nil {
			return err
		}
		ai, _ := aiClientNamed(c.AI)
		targets = []aiClient{ai}
	}
	var failures []error
	for _, ai := range targets {
		client, required := ai.plugin(), c.AI != ""
		app := appOf(ai)
		// アプリだけを使う人には、端末のプログラムが無くてもよい
		required = required && !app.present()
		if err := client.changeEnabled(enabled, required); err != nil {
			access, _ := client.access(findProgram)
			failures = append(failures, fmt.Errorf("%s: %w", client.label(access), err))
		}
		had := app.present() && app.installed()
		if err := app.change(os.Stdout, enabled, c.AI != "", ai.typed, askYes); err != nil {
			failures = append(failures, fmt.Errorf("%s: %w", client.program, err))
		}
		// アプリの部品は、使わないと外れる。次の update が戻さないように残す
		if had || app.present() && app.installed() {
			failures = append(failures, recordPlugins(appTargetName(ai)))
		}
	}
	return errors.Join(failures...)
}

type aiPlugin struct {
	name, program, manifest                 string
	list, listMarketplaces, install, update []string
	// installFolder は、置き場所（marketplace）を登録せず、プラグインのフォルダを渡して入れる（入っている物も同じ引数で替わる。替わらなければ replaceFirst）AI のプログラムの、入れる引数（置き場所を使うなら nil）
	installFolder func(dir string) []string
	// askFirst は、AI のプログラムがプラグインを入れるときにする確認の代わりに、初めて入れる前に端末の利用者に訊く文（空なら訊かない）
	askFirst string
	// replaceFirst は、同じ引数で入れ直しても入っている物が替わらない AI のプログラムで、先にそれを外す引数（無ければ外さない）
	replaceFirst    []string
	status          func([]byte) (string, bool, error)
	marketplacePath func([]byte) (string, bool, error)
	setEnabled      func(string, bool) error
	// trust は、包みのフォルダ bundle から入れたあとに、AI のプログラムが利用者の承認を待って止めている部品があれば、訊いて承認し、利用者に伝える文を返す（無ければ空。nil なら何もしない）。
	// updating なら、更新で止まった物だけを見る（まだ一度も承認していない物は、利用者が AI のプログラムの中で断ったのかもしれないので、更新のたびには訊かない）
	trust func(executable, bundle string, updating bool) string
	// hooksStopped は、AI のプログラム executable が、更新で変わったか増えた部品のフックを、利用者が承認するまで止めているか（known は、読めたか。止めることの無い AI のプログラムなら nil）
	hooksStopped func(executable string) (stopped, known bool)
	// installNote は、AI のプログラム executable にプラグインを入れたあと（入っていたときも）、要る設定を利用者に訊いて書き、利用者に伝える文を返す（頭に AI の名前を付けて出すので、文には入れない。無ければ空。nil なら何もしない）
	installNote func(executable string) string
	// files は、AI のプログラムのコマンドが無いときに、プラグインのファイルを matomezu が自分で出し入れする物（できない AI のプログラムなら nil）
	files *pluginFiles
}

// pluginFiles は、AI のプログラムのコマンドを使わずに、プラグインのファイルを出し入れする物
type pluginFiles struct {
	title string // 利用者に見せる、入れる先の名前
	// usable は、入れる先が在るか（プラグインがもう置いてあるときも）。missing は、無いときに利用者に伝える文
	usable  func() bool
	missing string
	placed  func() bool // プラグインが置いてあるか
	status  func() (string, bool, error)
	place   func(dir string) error
	enable  func(enabled bool) error
	remove  func() (removed bool, err error)
	// then は、置いたあとに利用者に伝える文
	then string
	// known は、置いてあるプラグインを、AI のプログラムのコマンドが入れたか（偽なら、コマンドが在れば入れ直す）
	known func() bool
}

// pluginAccess は、プラグインを出し入れする道: AI のプログラムのコマンド executable か、それが無ければ files（どちらか一方だけを持つ）
type pluginAccess struct {
	executable string
	files      *pluginFiles
}

// access は、プラグインを出し入れする道を選ぶ。find で AI のプログラムのコマンドが見つかればそれを使い、無ければファイルを使う。どちらもできなければその訳
func (p aiPlugin) access(find func(string) (string, error)) (pluginAccess, error) {
	executable, err := find(p.program)
	if err == nil {
		return pluginAccess{executable: executable}, nil
	}
	if p.files == nil {
		return pluginAccess{}, err
	}
	if !p.files.usable() {
		return pluginAccess{}, errors.New(p.files.missing)
	}
	return pluginAccess{files: p.files}, nil
}

// label は、利用者に伝える文の頭に付ける、入れる先の名前
func (p aiPlugin) label(a pluginAccess) string {
	if a.files != nil {
		return a.files.title
	}
	return p.program
}

// title は、利用者に見せる、入れる先の名前
func (p aiPlugin) title(a pluginAccess) string {
	if c, ok := aiClientOfProgram(p.program); ok && a.files == nil {
		return c.title
	}
	return p.label(a)
}

// installedWithoutProgram は、AI のプログラムのコマンドが無くても、matomezu の部品が入っていると分かるか
func installedWithoutProgram(c aiClient) bool {
	if app := appOf(c); app != nil && app.installed() {
		return true
	}
	if !withPlugin(c) {
		return false
	}
	files := c.plugin().files
	return files != nil && files.placed()
}

// note は、入れたあとに利用者に伝える文があれば書く
func (p aiPlugin) note(a pluginAccess) {
	if p.installNote == nil {
		return
	}
	if text := p.installNote(a.executable); text != "" {
		fmt.Printf("%s: %s\n", p.title(a), text)
	}
}

func (p aiPlugin) installed(a pluginAccess) (string, bool, error) {
	if a.files != nil {
		return a.files.status()
	}
	out, err := pluginOutput(a.executable, p.list...)
	if err != nil {
		return "", false, err
	}
	return p.status(out)
}

func (p aiPlugin) changeEnabled(enabled, required bool) error {
	access, err := p.access(findProgram)
	if err != nil {
		if !required {
			return nil
		}
		return err
	}
	installed, current, err := p.installed(access)
	if err != nil {
		return err
	}
	if installed == "" {
		if !required {
			return nil
		}
		return fmt.Errorf("matomezu's plugin is not installed")
	}
	if current != enabled {
		if err := p.switchEnabled(access, enabled); err != nil {
			return err
		}
		_, current, err = p.installed(access)
		if err != nil {
			return err
		}
		if current != enabled {
			return fmt.Errorf("the effective plugin setting did not change")
		}
	}
	state := "disabled"
	if enabled {
		state = "enabled"
	}
	fmt.Printf("%s: matomezu plugin %s. Open a new session to apply the change.\n", p.label(access), state)
	return nil
}

func (p aiPlugin) switchEnabled(a pluginAccess, enabled bool) error {
	if a.files != nil {
		return a.files.enable(enabled)
	}
	return p.setEnabled(a.executable, enabled)
}

// installBundled は、包みのプラグインを入れるか新しくする（updating は、matomezu update が入っている物を新しくするときか）
func (p aiPlugin) installBundled(access pluginAccess, updating bool) error {
	installed, enabled, err := p.installed(access)
	if err != nil {
		return err
	}
	if installed != "" && !enabled {
		return fmt.Errorf("matomezu's plugin is disabled for %s. Run matomezu plugin enable %s", p.label(access), p.program)
	}

	dir, err := pluginPath(p.name, os.Getenv(packageDirEnv), selfExecutable())
	if err != nil {
		return err
	}
	bundled, err := pluginVersion(filepath.Join(dir, p.manifest, "plugin.json"))
	if err != nil {
		return err
	}
	if p.installFolder != nil {
		return p.installFromFolder(access, dir, installed, bundled)
	}
	executable := access.executable
	out, err := pluginOutput(executable, p.listMarketplaces...)
	if err != nil {
		return err
	}
	source, found, err := p.marketplacePath(out)
	if err != nil {
		return err
	}
	// 別の matomezu（PATH にある、同じ版の別の入れ物）が登録した置き場所なら、その置き場所のまま入れる
	if found && !sameFile(source, dir) && !sameBundledVersion(source, p.manifest, bundled) {
		return fmt.Errorf("%s has a matomezu marketplace registered from another source. To switch to the bundled plugin, remove that registration first", p.program)
	}
	if found && installed == bundled {
		fmt.Printf("%s: matomezu plugin %s is already installed.\n", p.title(access), bundled)
		p.askTrust(executable, dir, updating)
		p.note(access)
		return nil
	}

	args := p.update
	if installed == "" {
		fmt.Fprintf(os.Stderr, "Installing the bundled matomezu plugin in your %s settings.\n", p.program)
		args = p.install
	} else {
		fmt.Fprintf(os.Stderr, "Updating the matomezu plugin for %s from %s to %s.\n", p.program, installed, bundled)
	}
	if !found {
		if err := runPluginCommand(executable, "plugin", "marketplace", "add", dir); err != nil {
			return err
		}
	}
	if err := runPluginCommand(executable, args...); err != nil {
		return err
	}
	got, enabled, err := p.installed(access)
	if err != nil {
		return err
	}
	if got != bundled || !enabled {
		return fmt.Errorf("%s did not report the bundled plugin version %s as installed and enabled", p.program, bundled)
	}
	fmt.Printf("%s: matomezu plugin %s is installed. Open a new session to load it.\n", p.title(access), bundled)
	p.askTrust(executable, dir, updating)
	p.note(access)
	if c, ok := aiClientOfProgram(p.program); ok && fromDesktop(p.program, executable) {
		fmt.Println(c.desktop.restart)
	}
	return nil
}

// askTrust は、AI のプログラムが承認を待って部品を止めていれば訊いて承認し（trust）、まだ止めているかを常駐に知らせる（画面が直し方を出す）。
// 同じ版が入っているときにも通る（端末の無い更新や、断ったあとに、利用者が打ち直して承認できるように）
func (p aiPlugin) askTrust(executable, bundle string, updating bool) {
	if p.trust != nil {
		if text := p.trust(executable, bundle, updating); text != "" {
			fmt.Println(text)
		}
	}
	p.tellHooks(executable)
}

// tellHooks は、AI のプログラムが、更新した部品のフックを止めているかを常駐に知らせる（読めなければ何もしない）
func (p aiPlugin) tellHooks(executable string) {
	if p.hooksStopped == nil {
		return
	}
	if stopped, known := p.hooksStopped(executable); known {
		tellHooksState(aiwire.HooksState{HooksOf: aiwire.HooksOf{Program: p.name, Space: process.Space()}, Stopped: stopped})
	}
}

// mayInstall は、初めて入れる（入っている版 installed が空の）ときに、askFirst を yes で利用者に訊く。はいでなければ、入れないわけを返す
func (p aiPlugin) mayInstall(installed string, yes func(question string) bool) error {
	if installed != "" || p.askFirst == "" || yes(p.askFirst) {
		return nil
	}
	return notAllowed{fmt.Errorf("the matomezu plugin was not installed in %s: run `matomezu plugin install %s` yourself in a terminal and answer yes", p.program, p.name)}
}

// installFromFolder は、置き場所を使わない AI のプログラムに、包みのフォルダ dir のプラグイン（版 bundled）を入れる（installed は入っている版。無ければ空）
func (p aiPlugin) installFromFolder(access pluginAccess, dir, installed, bundled string) error {
	// ファイルで置いた物は、あとから入ったコマンドで入れ直す（置いただけでは読まれなくなったとき、コマンドを入れれば直るように）
	reinstall := access.files == nil && p.files != nil && p.files.placed() && !p.files.known()
	if installed == bundled && !reinstall {
		fmt.Printf("%s: matomezu plugin %s is already installed.\n", p.title(access), bundled)
		p.note(access)
		return nil
	}
	if err := p.mayInstall(installed, askYes); err != nil {
		return err
	}
	if installed == "" {
		fmt.Fprintf(os.Stderr, "Installing the bundled matomezu plugin in your %s settings.\n", p.label(access))
	} else if reinstall {
		fmt.Fprintf(os.Stderr, "Installing the matomezu plugin again with %s.\n", p.program)
	} else {
		fmt.Fprintf(os.Stderr, "Updating the matomezu plugin for %s from %s to %s.\n", p.label(access), installed, bundled)
	}
	if installed != "" && access.files == nil && p.replaceFirst != nil {
		if err := runPluginCommand(access.executable, p.replaceFirst...); err != nil {
			return err
		}
	}
	if err := p.putFolder(access, dir); err != nil {
		return err
	}
	got, enabled, err := p.installed(access)
	if err != nil {
		return err
	}
	if got != bundled || !enabled {
		return fmt.Errorf("%s did not report the bundled plugin version %s as installed and enabled", p.label(access), bundled)
	}
	fmt.Printf("%s: matomezu plugin %s is installed. Open a new session to load it.\n", p.title(access), bundled)
	if access.files != nil {
		fmt.Println(access.files.then)
	}
	p.note(access)
	return nil
}

// putFolder は、フォルダ dir のプラグインを入れる
func (p aiPlugin) putFolder(a pluginAccess, dir string) error {
	if a.files == nil {
		return runPluginCommand(a.executable, p.installFolder(dir)...)
	}
	if err := a.files.place(dir); err != nil {
		return fmt.Errorf("%s: %w", a.files.title, err)
	}
	return nil
}

// sameBundledVersion は、置き場所のフォルダ source のプラグインの版が bundled か（manifest はプラグインの名乗りのフォルダ。読めなければ偽）
func sameBundledVersion(source, manifest, bundled string) bool {
	v, err := pluginVersion(filepath.Join(source, manifest, "plugin.json"))
	return err == nil && v == bundled
}

func pluginVersion(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	var manifest struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(data, &manifest); err != nil {
		return "", fmt.Errorf("%s: %w", path, err)
	}
	if manifest.Version == "" {
		return "", fmt.Errorf("%s does not specify a plugin version", path)
	}
	return manifest.Version, nil
}

func pluginOutput(executable string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, executable, args...)
	cmd.Stderr = os.Stderr
	// 入口（npm の codex など）だけが止まり、その子が出力を掴んだままでも、待ち続けない
	cmd.WaitDelay = time.Second
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("%s %s: %w", filepath.Base(executable), strings.Join(args, " "), err)
	}
	return out, nil
}

func runPluginCommand(executable string, args ...string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, executable, args...)
	cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("%s %s: %w", filepath.Base(executable), strings.Join(args, " "), err)
	}
	return nil
}
