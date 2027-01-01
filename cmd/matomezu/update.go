package main

// 版を上げる（matomezu update）: 入れ方（npm・Volta・pnpm・bun）を本体のパッケージのフォルダから見分けて、その道具で新しい版を入れ（install.ps1 で入れた物は、自分で取って置き直す。app.go）、
// 残り（AI に入れたプラグインを同じ版にし、古い常駐を立て直し、結果を伝える）は、入れた新しい版の matomezu update --placed に任せる。見分けられない入れ方では、打つコマンドを見せて止まる

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/Masterminds/semver/v3"

	"github.com/umaxyon/matomezu/internal/browser"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/npmreg"
)

// updateCmd の隠しの引数は、リリース済みの古い版（placedArgs）と install.ps1 が呼ぶ。消さず、意味も変えず、必ず要る引数を足さない
type updateCmd struct {
	NoWait     bool   `help:"Install the newest version now, this one time, even if your npm, pnpm or bun settings make new versions wait."`
	Placed     bool   `hidden:"" help:"The new matomezu is already installed (by the matomezu update of the version before, or install.ps1): only update the plugins and the server."`
	From       string `hidden:"" help:"With --placed: the version before the update, to tell the user."`
	FromScreen bool   `hidden:"" help:"The server started this for the screen: tell the server that runs at the end when something failed."`
}

// placedArgs は、版 from の matomezu が、入れた新しい版に残りを任せる呼び方
func placedArgs(from string, fromScreen bool) []string {
	args := []string{"update", "--placed", "--from=" + from}
	if fromScreen {
		args = append(args, "--from-screen")
	}
	return args
}

// installer は、本体を入れた道具の名前と、打つコマンド tool（npm・pnpm・bun）。install.ps1 で入れた物は、コマンドの代わりに、置き場の実行ファイル app
type installer struct {
	name string
	tool string
	app  string
}

// currentInstaller は、動いているこの本体を入れた道具
func currentInstaller() (installer, bool) {
	return installerOf(selfExecutable(), os.Getenv(packageDirEnv))
}

// installerOf は、実行ファイル exe を入れた道具。exe の場所を、入口の伝えたパッケージのフォルダ dir より先に見る（npm の matomezu の子から起動されると、その環境変数を継ぐ）
func installerOf(exe, dir string) (installer, bool) {
	if home.AppOf(exe) != "" {
		return installer{name: "install.ps1", app: exe}, true
	}
	return installerFor(dir)
}

// installerFor は、本体のパッケージのフォルダ dir から、入れた道具を見分ける。見分けられなければ ok が偽
func installerFor(dir string) (installer, bool) {
	p := strings.ToLower(strings.ReplaceAll(dir, `\`, "/"))
	switch {
	case p == "":
		return installer{}, false
	case strings.Contains(p, "/volta/tools/image/packages/") || strings.Contains(p, "/.volta/tools/image/packages/"):
		// Volta は npm i -g を受けて自分で入れる
		return installer{name: "Volta", tool: "npm"}, true
	case strings.Contains(p, "/pnpm/") || strings.Contains(p, "/.pnpm/"):
		return installer{name: "pnpm", tool: "pnpm"}, true
	case strings.Contains(p, "/.bun/install/global/"):
		return installer{name: "bun", tool: "bun"}, true
	case strings.HasSuffix(p, "/node_modules/matomezu"):
		return installer{name: "npm", tool: "npm"}, true
	}
	return installer{}, false
}

// updater は、版を上げるのに使う、OS への口（テストで差し替える）
type updater struct {
	out io.Writer
	// findProgram は、プログラムの実行ファイルを探す（claude は Desktop の置き場も見る）
	findProgram func(string) (string, error)
	// findAll は、PATH にある名前 name の実行ファイルの全部（PATH の順。同じ実体は 1 つに）
	findAll func(string) []string
	run     func(name string, args ...string) error
	// runNoInput は、端末の入力を渡さずに流す（pnpm は、入力があると、待ちの中の版を利用者の設定に書き足して入れるかを聞く）
	runNoInput func(name string, args ...string) error
	output     func(name string, args ...string) (string, error)
	// ask は、フォルダ dir（空なら今のフォルダ）で、端末に何も出さずに道具に聞く（時間を限る）。失敗したときの誤りに、道具の出した文が入る
	ask func(dir, name string, args ...string) (string, error)
	// pluginInstalled は、AI のプログラム ai（claude・codex）に matomezu のプラグインが入っているか
	pluginInstalled func(ai, executable string) bool
	// installedWithoutProgram は、AI のプログラムのコマンドが無くても、部品が入っていると分かるか（デスクトップアプリに別に入れる部品か、ファイルで置いた部品）
	installedWithoutProgram func(aiClient) bool
	// partsInstalled は、AI のプログラムの設定に書いて入れる部品（aiClients の parts）が入っているか
	partsInstalled func(c aiClient) bool
	// restartServer は、古い常駐を新しい版で立て直す（立っていなければ何もしない）
	restartServer func() error
	// tellHooks は、部品を入れ直した AI のプログラムが、変わったフックを止めているかを、立て直した常駐に知らせる
	tellHooks func(ai aiClient, executable string)
	// forgetPaneKeys は、内蔵ブラウザのタブの鍵を無効にする（入れ替える間は、matomezu のコマンドが無いことがある）
	forgetPaneKeys func()
	// updateApp は、install.ps1 で入れた本体を、版 from より新しい版があれば置き直す
	updateApp func(from string) error
	now       func() time.Time
	// newest は、npm の設定のレジストリに聞いた一番新しい版
	newest func() (string, error)
	// modules は、本体のパッケージがある node_modules のフォルダ（npm で入れた物でなければ使わない）
	modules string
}

func (c *updateCmd) Run() error {
	// 残りを任されたときは、開発の版でも進む（PATH の先頭が開発の版なら、違う版がほかにもある事を finish が見せる）
	if version == devVersion && !c.Placed {
		return errors.New("this matomezu is a development build: update it from its repository")
	}
	in, ok := currentInstaller()
	if ok && in.name == "Volta" {
		leaveVolta()
	}
	u := updater{
		out:         os.Stdout,
		findProgram: findProgram,
		findAll:     findAllOnPath,
		run: func(name string, args ...string) error {
			cmd := exec.Command(name, args...)
			// 入力も渡す（プラグインを入れ直すとき、AI のプログラムが止めた部品を代わりに直してよいかを端末の利用者に訊く）
			cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
			return cmd.Run()
		},
		runNoInput: func(name string, args ...string) error {
			cmd := exec.Command(name, args...)
			cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
			return cmd.Run()
		},
		output: func(name string, args ...string) (string, error) {
			cmd := exec.Command(name, args...)
			cmd.Stderr = os.Stderr
			b, err := cmd.Output()
			return strings.TrimSpace(string(b)), err
		},
		ask: askTool,
		now: time.Now,
		pluginInstalled: func(ai, executable string) bool {
			p, err := aiPluginFor(ai)
			if err != nil {
				return false
			}
			v, _, err := p.installed(pluginAccess{executable: executable})
			return err == nil && v != ""
		},
		installedWithoutProgram: installedWithoutProgram,
		partsInstalled:          func(c aiClient) bool { return c.parts.installed() },
		restartServer:           restartOlderServer,
		tellHooks:               func(ai aiClient, executable string) { ai.plugin().tellHooks(executable) },
		forgetPaneKeys:          forgetPaneKeys,
		modules:                 filepath.Dir(os.Getenv(packageDirEnv)),
		newest: func() (string, error) {
			return latestVersion(context.Background(), http.DefaultClient, npmreg.FromEnv())
		},
	}
	u.updateApp = func(from string) error { return updateApp(filepath.Dir(in.app), from, u.run) }
	var err error
	if c.Placed {
		if err = u.finish(in, c.From, version); err == nil {
			tellUpdateEnded("done")
		}
	} else {
		err = u.update(in, ok, version, c.FromScreen, c.NoWait)
	}
	// 新しい版が伝える前に落ちたときのため、任せた側も伝える（2 度届いてもよい）
	if err != nil && c.FromScreen {
		tellUpdateEnded("failed")
	}
	return err
}

// askLimit は、道具に聞くのを待つ長さ（pnpm は、つながらないと 1 分より長くやり直す）
const askLimit = 60 * time.Second

func askTool(dir, name string, args ...string) (string, error) {
	return askWithin(askLimit, dir, name, args...)
}

func askWithin(limit time.Duration, dir, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	// 道具の入口（npm.cmd など）だけが止まり、その子が出力を掴んだままでも、待ち続けない
	cmd.WaitDelay = time.Second
	var told strings.Builder
	cmd.Stderr = &told
	b, err := cmd.Output()
	if ctx.Err() != nil {
		err = fmt.Errorf("no answer in %s: %w", limit, ctx.Err())
	}
	if err != nil {
		return "", fmt.Errorf("%s: %w\n%s", strings.Join(append([]string{name}, args...), " "), err, strings.TrimSpace(told.String()))
	}
	return strings.TrimSpace(string(b)), nil
}

// update は、版 from の本体を、入れた道具 in（known が偽なら、見分けられなかった）で上げ、残りを新しい版に任せる。noWait なら、利用者が決めた待ち時間を、この 1 回だけ待たない
func (u updater) update(in installer, known bool, from string, fromScreen, noWait bool) error {
	if !known {
		// latest と打たせると、待ち時間を決めている人は古い版に戻る
		if newest, err := asVersion(u.newest()); err == nil {
			fmt.Fprintln(u.out, "matomezu could not tell how it was installed. Update it with the tool you installed it with, for example:")
			fmt.Fprintf(u.out, "  %s install -g matomezu@%s\n", typedName("npm"), newest)
		} else {
			fmt.Fprintln(u.out, "matomezu could not tell how it was installed. Update it with the tool you installed it with.")
		}
		return errors.New("not updated")
	}
	if err := u.install(in, from, noWait); err != nil {
		return err
	}
	self, err := u.placed(in)
	if err != nil {
		return err
	}
	if err := u.run(self, placedArgs(from, fromScreen)...); err != nil {
		return fmt.Errorf("matomezu is in place, but not everything was updated: %w", err)
	}
	return nil
}

// finish は、入れ終えた版 to（動いているこの本体）が行う、更新の残り。from は前の版（空なら分からない）。入れた道具を見分けられなくても進む
func (u updater) finish(in installer, from, to string) error {
	u.forgetPaneKeys()
	self, err := u.placed(in)
	if err != nil {
		return err
	}
	// AI ごとの部品の行は PATH の matomezu を呼ぶ。版の違う matomezu がほかにもあれば、部品は入れない（新しい部品を古い本体が動かす組を作らない）。
	// 全部を上げれば、最後に上げた物が、そろった版の部品を入れる
	if found := u.versions(in.app); len(found) > 1 {
		fmt.Fprintln(u.out, "matomezu of different versions are found on this machine. Update all of them:")
		for _, f := range found {
			fmt.Fprintf(u.out, "  %s update   (%s)\n", f.path, f.version)
		}
		if err := u.restartServer(); err != nil {
			return errors.Join(errors.New("other matomezu of other versions are found"), fmt.Errorf("the server: %w", err))
		}
		return errors.New("other matomezu of other versions are found")
	}
	var failures []error
	placed := map[string]string{} // 部品を入れ直した AI のプログラムの名前 → 実行ファイル
	for _, ai := range aiClients {
		if !withPlugin(ai) {
			continue
		}
		program := ai.plugin().program
		executable, err := u.findProgram(program)
		install := []string{"plugin", "install", program}
		if ai.app != nil {
			install = append(install, "--installed-only")
		}
		if (err != nil || !u.pluginInstalled(program, executable)) && !u.installedWithoutProgram(ai) {
			continue
		}
		if err := u.run(self, install...); err != nil {
			failures = append(failures, fmt.Errorf("the plugin for %s: %w", program, err))
		}
		if executable != "" {
			placed[ai.name] = executable
		}
	}
	for _, ai := range aiClients {
		if ai.parts == nil {
			continue
		}
		if _, err := u.findProgram(ai.command()); err != nil || !u.partsInstalled(ai) {
			continue
		}
		add := ai.parts.add(to)
		if err := u.run(add[0], add[1:]...); err != nil {
			failures = append(failures, fmt.Errorf("the plugin for %s: %w", ai.command(), err))
		}
	}
	if err := u.restartServer(); err != nil {
		failures = append(failures, fmt.Errorf("the server: %w", err))
	}
	for _, ai := range aiClients {
		if executable := placed[ai.name]; executable != "" {
			u.tellHooks(ai, executable)
		}
	}
	left := u.leftOlder(in, to)
	if left != nil {
		failures = append(failures, left)
	}
	if from == "" || from == to {
		if left == nil {
			fmt.Fprintf(u.out, "matomezu %s is the newest.\n", to)
		}
	} else {
		fmt.Fprintf(u.out, "matomezu is updated from %s to %s. Open %s conversations load the update themselves after their next turn (the matomezu screen shows the ones that need a restart). Restart the other open AI conversations.\n", from, to, selfReloadingTitles())
	}
	return errors.Join(failures...)
}

// leftOlder は、道具 in が入れた版 to より新しい版が出ているという誤り（最新が分からない・道具のコマンドで入れた物でないなら nil）
func (u updater) leftOlder(in installer, to string) error {
	if in.tool == "" {
		return nil
	}
	newest, err := u.newestFor(in)
	if err != nil || !versionLess(to, newest) {
		return nil
	}
	return fmt.Errorf("matomezu %s is out, but %s installed %s.", newest, in.name, to)
}

// asVersion は、最新を聞いた答え v を、版として読めなければ誤りにする（読めない字を versionLess に渡すと、文字列で比べて古い版を通す）
func asVersion(v string, err error) (string, error) {
	if err != nil {
		return "", err
	}
	if _, err := semver.StrictNewVersion(v); err != nil {
		return "", fmt.Errorf("the newest version was told as %q: %w", v, err)
	}
	return v, nil
}

// newestFor は、道具 in で入る matomezu の一番新しい版（待ちの中の版も）。
// 道具に聞くのは、入れるときと同じレジストリを見るため（.npmrc のプロキシや、bunfig.toml だけに書いたレジストリ）。答えなければ、npm の設定のレジストリに自分で聞く
func (u updater) newestFor(in installer) (string, error) {
	told, err := asVersion(u.toolsNewest(in))
	if err == nil {
		return told, nil
	}
	newest, asked := asVersion(u.newest())
	if asked == nil {
		return newest, nil
	}
	return "", errors.Join(err, asked)
}

// toolsNewest は、道具 in が答える dist-tag latest。今いるフォルダのプロジェクトの設定を見ない聞き方をする（グローバルに入れるときは見ないので）
func (u updater) toolsNewest(in installer) (string, error) {
	want := []string{"matomezu", "dist-tags.latest"}
	switch in.tool {
	case "pnpm":
		dir, err := u.pnpmGlobalDir()
		if err != nil {
			return "", err
		}
		// pnpm 11 からは view に -g が無く、pnpm 10 までは -C を npm にそのまま渡して失敗する
		return u.ask(dir, "pnpm", append([]string{"view"}, want...)...)
	case "bun":
		return u.ask("", "bun", append([]string{"pm", "view", "-g"}, want...)...)
	}
	return u.ask("", "npm", append([]string{"view", "-g"}, want...)...)
}

// waitFlags は、版を入れるコマンドに付ける、待ち時間の指定と、利用者の待ち時間を待つか（waits）。noWait なら、この 1 回だけ待たない。
// pnpm は、待つはずの版を名指しで入れると、その版を利用者の設定の minimumReleaseAgeExclude に書き足す（pnpm 11 では、利用者が書いた一覧が効かなくなる）。
// 利用者が待ち時間を決めていなければ待たず（書き足さない）、決めていれば、待ちの中の版は書き足さずに断らせる
func (u updater) waitFlags(in installer, noWait bool) (flags []string, waits bool) {
	switch {
	case in.tool == "pnpm" && (noWait || u.pnpmWaitUnset()):
		return []string{"--config.minimum-release-age=0"}, false
	case in.tool == "pnpm":
		return []string{"--config.minimum-release-age-strict=true"}, true
	case !noWait:
		return nil, true
	case in.tool == "bun":
		return []string{"--minimum-release-age=0"}, false
	}
	// min-release-age を知らない npm もあり、知る npm でも before は min-release-age に勝つ。時計のずれに掛からないよう、明日の日付にする（npm は日付だけを UTC の 0 時と読む）
	return []string{"--before=" + u.now().UTC().AddDate(0, 0, 1).Format(time.DateOnly)}, false
}

// pnpmGlobalDir は、pnpm がグローバルに入れるフォルダ
func (u updater) pnpmGlobalDir() (string, error) {
	dir, err := u.output("pnpm", "root", "-g")
	if err != nil {
		return "", err
	}
	if dir == "" {
		return "", errors.New("pnpm did not tell its global folder")
	}
	// pnpm 10 までは、その中の node_modules を答える
	if filepath.Base(dir) == "node_modules" {
		dir = filepath.Dir(dir)
	}
	return dir, nil
}

// pnpmWaitUnset は、出て間もない版を待つ決まりを、利用者が pnpm の設定で決めていないか（聞けない・読めない答えなら偽）。
// グローバルに入れる物だけに効く設定（グローバルのフォルダの pnpm-workspace.yaml）は、そのフォルダで聞かないと答えに出ない
func (u updater) pnpmWaitUnset() bool {
	dir, err := u.pnpmGlobalDir()
	if err != nil {
		return false
	}
	// pnpm 12 は、グローバルに入れる物だけの設定を globalPackagesConfig の下に書かせる（知らない版は undefined と答える）
	for _, in := range []string{"", "globalPackagesConfig."} {
		age, err := u.output("pnpm", "-C", dir, "config", "get", in+"minimumReleaseAge")
		if err != nil || age != "undefined" {
			return false
		}
		// 時間を決めずに true とだけ書いた人は、pnpm の既定の時間を守らせたい人
		strict, err := u.output("pnpm", "-C", dir, "config", "get", in+"minimumReleaseAgeStrict")
		if err != nil || strict != "undefined" && strict != "false" {
			return false
		}
	}
	return true
}

// executablePackage は、この OS と CPU の実行ファイルのパッケージ（scripts/npm-pack/manifest.ts の platformPackageName と同じ名前）
func executablePackage(goos, goarch string) string {
	if goos == "windows" {
		goos = "win32"
	}
	if goarch == "amd64" {
		goarch = "x64"
	}
	return "@matomezu/cli-" + goos + "-" + goarch
}

// executableRefused は、道具 in が実行ファイルのパッケージの版 want を入れられないという誤り（何も変えずに試させる）。
// 利用者が matomezu だけを待ちから外していると、npm と bun は本体だけを入れ、実行ファイルを黙って飛ばす。pnpm は自分で断る
func (u updater) executableRefused(in installer, want string) error {
	pkg := executablePackage(runtime.GOOS, runtime.GOARCH) + "@" + want
	switch in.tool {
	case "bun":
		_, err := u.ask("", "bun", "add", "-g", "--dry-run", pkg)
		return err
	case "npm":
		// -g を付けると、Volta が受けて本当に入れようとする。空のフォルダに入れる形で試す
		dir, err := os.MkdirTemp("", "matomezu-update-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(dir)
		_, err = u.ask("", "npm", "install", "--dry-run", "--no-audit", "--no-fund", "--prefix", dir, pkg)
		return err
	}
	return nil
}

// install は、入れた道具 in で、版 from より新しい版があれば入れる。版はいつも名指しする: latest と頼むと、待ち時間を決めている人には、待ちを過ぎた古い版が入る
func (u updater) install(in installer, from string, noWait bool) error {
	if in.app != "" {
		fmt.Fprintln(u.out, "Updating matomezu in", filepath.Dir(in.app))
		u.forgetPaneKeys()
		if err := u.updateApp(from); err != nil {
			return fmt.Errorf("%w\nIf this goes on, run this in PowerShell: %s", err, installAgain)
		}
		return nil
	}
	newest, err := u.newestFor(in)
	if err != nil {
		return fmt.Errorf("matomezu could not find out the newest version, so nothing was changed.\n%w", err)
	}
	if !versionLess(from, newest) {
		return nil
	}
	flags, waits := u.waitFlags(in, noWait)
	verb := "add"
	if in.tool == "npm" {
		verb = "install"
	}
	args := append(append([]string{in.tool, verb, "-g"}, flags...), "matomezu@"+newest)
	cmd := strings.Join(args, " ")
	if waits {
		if err := u.executableRefused(in, newest); err != nil {
			return fmt.Errorf("%w%s", err, u.stillWaiting(in, from, newest))
		}
	}
	fmt.Fprintf(u.out, "Updating matomezu with %s: %s\n", in.name, cmd)
	// 聞いたり試したりする間に出た鍵も無効にするよう、入れる直前に行う
	u.forgetPaneKeys()
	run := u.run
	if in.tool == "pnpm" {
		run = u.runNoInput
	}
	if err := run(args[0], args[1:]...); err != nil {
		why := u.stoppedNpm(in, cmd)
		if why == "" && waits {
			why = u.stillWaiting(in, from, newest)
		}
		return fmt.Errorf("%s: %w%s", cmd, err, why)
	}
	return nil
}

// stillWaiting は、道具 in が版 newest を入れなかったときの、利用者の待ち時間のせいかもしれないという案内。版 from が残っていると確かめられなければ空。
// 道具の誤りの文は読み分けない
func (u updater) stillWaiting(in installer, from, newest string) string {
	self, err := u.placed(in)
	if err != nil {
		return ""
	}
	if v, err := u.ask("", self, "version"); err != nil || v != from {
		return ""
	}
	me := typedName("matomezu")
	return fmt.Sprintf("\nmatomezu is still %s. If %s refused %s because it is too new, the waiting time in your %s settings is the reason: run %s update again after it has passed, or run %s update --no-wait to update now.",
		from, in.tool, newest, in.tool, me, me)
}

// stoppedNpm は、道具 in が npm で、止まった npm の残りがあるときの直し方（無ければ空）。cmd は、消したあとに打つコマンド。
// npm は入れ替える間、前の物を .matomezu-<英数字> に改名しておき、残っていると次に入れるのを断る版がある。別の npm が動いている最中のこともあるので、自分では消さない
func (u updater) stoppedNpm(in installer, cmd string) string {
	if in.name != "npm" {
		return ""
	}
	entries, err := os.ReadDir(u.modules)
	if err != nil {
		return ""
	}
	var left strings.Builder
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".matomezu-") {
			fmt.Fprintf(&left, "\n  1. Delete this folder: %s", filepath.Join(u.modules, e.Name()))
		}
	}
	if left.Len() == 0 {
		return ""
	}
	return "\na stopped npm install left a folder that blocks the next one. To repair it:" + left.String() + "\n  2. Run: " + cmd
}

// placed は、入れ終えた matomezu の実行ファイル。
// install.ps1 で入れた物は、PATH で探さない（画面から流す update は、PATH に足す前からの環境のことがある）
func (u updater) placed(in installer) (string, error) {
	if in.app != "" {
		return in.app, nil
	}
	self, err := u.findProgram("matomezu")
	if err != nil {
		return "", fmt.Errorf("matomezu is not found on PATH after updating: %w", err)
	}
	return self, nil
}

// foundMatomezu は、PATH にある matomezu の 1 つと、その版
type foundMatomezu struct {
	path, version string
}

// versions は、PATH にある matomezu と、install.ps1 で入れた app（空なら無し。フルパスで打つと PATH に無いことがある）が 2 つ以上の版に分かれていれば、その全部を返す（そろっていれば 1 つ以下。版を言えない物は数えない）
func (u updater) versions(app string) []foundMatomezu {
	paths := u.findAll("matomezu")
	if app != "" && !slices.ContainsFunc(paths, func(p string) bool { return samePathDir(p, app) }) {
		paths = append(paths, app)
	}
	var found []foundMatomezu
	seen := map[string]bool{}
	for _, path := range paths {
		v, err := u.output(path, "version")
		if err != nil || v == "" {
			continue
		}
		found = append(found, foundMatomezu{path, v})
		seen[v] = true
	}
	if len(seen) < 2 {
		return nil
	}
	return found
}

// findAllOnPath は、PATH の各フォルダにある名前 name の実行ファイル（PATH の順。同じ実体は 1 つに）。
// WSL では、Windows のドライブ（/mnt/ の下）の物は数えない（Windows の AI のプログラムが使う、別の OS の matomezu）
func findAllOnPath(name string) []string {
	var found []string
	seen := map[string]bool{}
	wsl := browser.OnWSL()
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		if dir == "" {
			continue
		}
		path, err := exec.LookPath(filepath.Join(dir, name))
		if err != nil {
			continue
		}
		real := path
		if r, err := filepath.EvalSymlinks(path); err == nil {
			real = r
		}
		if wsl && strings.HasPrefix(real, "/mnt/") {
			continue
		}
		if seen[real] {
			continue
		}
		seen[real] = true
		found = append(found, path)
	}
	return found
}

// voltaRecursion は、Volta が自分の起動したプログラムに付ける印。これがあると、子が打つ npm i -g を Volta が横取りせず、Volta の管理の外（node の置き場）に入る
const voltaRecursion = "_VOLTA_TOOL_RECURSION"

// leaveVolta は、Volta から起動されたこのプロセスの環境を、利用者が打ったときと同じにする: 印を外し、Volta が PATH の頭に足した node の置き場（tools/image の下）を外す
func leaveVolta() {
	_ = os.Unsetenv(voltaRecursion)
	_ = os.Setenv("PATH", withoutVoltaImages(os.Getenv("PATH")))
}

// withoutVoltaImages は、PATH から Volta の tools/image の下のフォルダを外した物
func withoutVoltaImages(path string) string {
	var kept []string
	for _, d := range filepath.SplitList(path) {
		p := strings.ToLower(strings.ReplaceAll(d, `\`, "/"))
		if strings.Contains(p, "/volta/tools/image/") || strings.Contains(p, "/.volta/tools/image/") {
			continue
		}
		kept = append(kept, d)
	}
	return strings.Join(kept, string(os.PathListSeparator))
}

// restartOlderServer は、立っている常駐が今入っている版より古ければ、止めて今の版で立て直す（ensure が見る）。
// 相手の常駐を使う保管庫では何もしない（その常駐は、相手の OS の matomezu update が立て直す）
func restartOlderServer() error {
	h, err := openHome()
	if err != nil {
		return err
	}
	if u, err := h.ReadCounterpart(); err != nil || u != nil {
		return err
	}
	s, err := running(h)
	if err != nil || s == nil {
		return err
	}
	_, err = ensure(h, serverFlags{})
	return err
}

// selfReloadingTitles は、開いている会話が更新した部品を自分で読み直す AI のプログラムの名前（aiClients の reloadsItself。「a, b and c」の形）
func selfReloadingTitles() string {
	var titles []string
	for _, c := range aiClients {
		if c.reloadsItself {
			titles = append(titles, c.title)
		}
	}
	return joinWords(titles, "and")
}
