package main

// プラグインを外す（matomezu plugin remove）: npm で matomezu を消すと、AI のプログラムに入れたプラグインと置き場所の登録が残る（npm は消すときにパッケージの処理を走らせない）。
// 消す前にこれを打ってもらい、常駐を止め、AI のプログラムごとの CLI でプラグインを外す。npm の入口が写した実行ファイルは消し、matomezu 本体と保管庫フォルダ（利用者のデータ）は消さない。
// install.ps1 で入れた物は、matomezu uninstall（uninstall.go）がこれも行い、本体まで消す

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"

	"github.com/umaxyon/matomezu/internal/home"
)

type pluginRemoveCmd struct {
	AI []string `arg:"" optional:"" help:"The AI programs to remove the plugin from: ${removableAIs} (all of them that are found when omitted)."`
}

// remover は、プラグインを外すのに使う、OS への口（テストで差し替える）
type remover struct {
	out io.Writer
	// findProgram は、AI のプログラムの実行ファイルを探す（claude は Desktop の置き場も見る）
	findProgram func(string) (string, error)
	run         func(name string, args ...string) error
	// afterRemove は、AI のプログラムの afterRemove（利用者の設定から、matomezu が書いた物を消す）
	afterRemove func(aiClient) []string
	// removeFiles は、AI のプログラムのコマンドが無いときに、ファイルで置いたプラグインを消し、在ったかを返す
	removeFiles func(aiClient) (bool, error)
}

// Run は、常駐を止めてから、AI ごとにプラグインを外し、残りの手順を出す
func (c *pluginRemoveCmd) Run() error {
	return withPluginLock(c.removeInstalled)
}

// removePlugins は、この OS の常駐を止めてから、名前 names の AI（空なら全部）のプラグインを外す
func removePlugins(names []string) error {
	if err := stopHere(); err != nil {
		fmt.Printf("The matomezu server could not be stopped: %v\n", err)
	}
	forgetPaneKeys() // 相手の OS の常駐と、止められなかった常駐に残る
	r := remover{out: os.Stdout, findProgram: findProgram, run: func(name string, args ...string) error {
		cmd := exec.Command(name, args...)
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		return cmd.Run()
	}, removeFiles: func(c aiClient) (bool, error) {
		if !withPlugin(c) || c.plugin().files == nil {
			return false, nil
		}
		return c.plugin().files.remove()
	}, afterRemove: func(c aiClient) []string {
		if c.afterRemove == nil {
			return nil
		}
		return c.afterRemove()
	}}
	want, err := namedAIs(names)
	if err != nil {
		return err
	}
	removed := removedTargets(want, func(c aiClient) bool {
		_, err := findProgram(c.command())
		return err == nil || installedWithoutProgram(c)
	}, func(c aiClient) bool { return appOf(c).present() })
	return errors.Join(r.remove(names), recordPlugins(removed...))
}

// removedTargets は、AI want（空なら全部）を外すときに、update が戻さないよう記録に残す名前。全部を外すときは、ここに在る AI（found）とアプリ（foundApp）だけ
// （あとから入れる AI と、まだ対応を始めていない AI は、update で入る）
func removedTargets(want map[string]bool, found, foundApp func(aiClient) bool) []string {
	var out []string
	for _, c := range aiClients {
		named := want[c.name]
		if len(want) > 0 && !named {
			continue
		}
		if named || !c.later && found(c) {
			out = append(out, c.name)
		}
		if c.app != nil && (named || !c.later && foundApp(c)) {
			out = append(out, appTargetName(c))
		}
	}
	return out
}

// tellBooksStay は、保管庫フォルダのブックが残ることを知らせる
func tellBooksStay() {
	if h, err := openHome(); err == nil {
		fmt.Printf("Your books stay in %s. Delete the folder yourself if you no longer need them.\n", residentDir(h))
	}
}

// pluginRemoval は、matomezu plugin remove の全体に使う、OS への口（テストで差し替える）
type pluginRemoval struct {
	out io.Writer
	// removePlugins は、常駐を止めて、名前の AI（空なら全部）のプラグインを外す
	removePlugins func(names []string) error
	// app は、install.ps1 で入れた物か（本体は matomezu uninstall が消す）
	app           bool
	binDir        func() (string, error)
	tellBooksStay func()
}

func (c *pluginRemoveCmd) removeInstalled() error {
	return pluginRemoval{
		out: os.Stdout, removePlugins: removePlugins, app: home.AppOf(selfExecutable()) != "", binDir: home.BinDir, tellBooksStay: tellBooksStay,
	}.remove(c.AI)
}

// remove は、名前 names の AI（空なら全部）のプラグインを外す。AI を選んだときは、ほかの AI が使い続けるので、本体の写しを消さず、本体の消し方も出さない
func (p pluginRemoval) remove(names []string) error {
	if _, err := namedAIs(names); err != nil {
		return err
	}
	err := p.removePlugins(names)
	if len(names) > 0 {
		return err
	}
	if p.app {
		fmt.Fprintln(p.out, "To remove matomezu itself: matomezu uninstall")
		return err
	}
	// 写した実行ファイル（npm の入口が版ごとに写した物）も消す。Windows では動いている物が残る
	if dir, derr := p.binDir(); derr == nil {
		if rerr := os.RemoveAll(dir); rerr != nil {
			fmt.Fprintf(p.out, "Some copies of matomezu are in use and stay in %s. Delete the folder after closing the AI programs.\n", dir)
		}
	}
	p.tellBooksStay()
	fmt.Fprintf(p.out, "Close %s, then remove matomezu: %s uninstall -g matomezu\n", aiAppTitles(), typedName("npm"))
	return err
}

// namedAIs は、名前 names の AI の、部品の組の名前の集まり（知らない名前は断る）
func namedAIs(names []string) (map[string]bool, error) {
	want := map[string]bool{}
	for _, n := range names {
		c, ok := aiClientNamed(n)
		if !ok {
			return nil, fmt.Errorf("unknown AI program %q (%s)", n, aiClientNames(func(aiClient) bool { return true }))
		}
		want[c.name] = true
	}
	return want, nil
}

// stopHere は、この OS の常駐を止める（相手の常駐を使う保管庫では、その常駐は止めない。相手の OS の AI のプログラムが使っている）
func stopHere() error {
	useDevHere()
	h, err := openHome()
	if err != nil {
		return err
	}
	if u, err := h.ReadCounterpart(); err != nil {
		return err
	} else if u != nil {
		fmt.Printf("The matomezu server of %s keeps running.\n", counterpartName(*u))
		return nil
	}
	return (&stopCmd{}).Run()
}

// remove は、名前 names の AI（空なら全部）のプラグインを外す。AI のプログラムが見つからない AI は、ファイルで置いたプラグインがあれば消し、外すのに失敗しても残りを続ける。
// 設定に書いて入れる部品は、外したあとも（AI のプログラムが見つからなくても）設定に行が残っていれば失敗にする。
// 入れていないプラグインを外すと、AI の CLI によっては失敗で返る（入れたかは CLI ごとに見分け方が違うので、確かめずに打つ）
func (r remover) remove(names []string) error {
	want, err := namedAIs(names)
	if err != nil {
		return err
	}
	var failed []string
	var failures []error
	for _, rm := range aiClients {
		if len(want) > 0 && !want[rm.name] {
			continue
		}
		prog := rm.command()
		executable, err := r.findProgram(prog)
		if err != nil {
			removed, err := r.removeFiles(rm)
			switch {
			case err != nil:
				failures = append(failures, fmt.Errorf("%s: the matomezu plugin could not be removed: %w", rm.name, err))
			case removed:
				fmt.Fprintf(r.out, "%s: the matomezu plugin is removed\n", rm.name)
			default:
				fmt.Fprintf(r.out, "%s: skipped (%s was not found)\n", rm.name, prog)
			}
		} else {
			for _, c := range rm.removeCommands() {
				fmt.Fprintf(r.out, "%s: %s\n", rm.name, strings.Join(c, " "))
				if err := r.run(executable, c[1:]...); err != nil {
					fmt.Fprintf(r.out, "%s: failed: %v\n", rm.name, err)
					failed = append(failed, strings.Join(c, " "))
				}
			}
		}
		// 外せなくても成功で終わる AI のプログラムがあり、見つからない AI のプログラムの設定にも行は残るので、設定を読み直して確かめる
		if rm.parts != nil {
			if left := rm.parts.files(); len(left) > 0 {
				failures = append(failures, fmt.Errorf("%s: the matomezu plugin may still be in %s. If its line is in the plugins there, delete it", rm.name, strings.Join(left, " and ")))
			}
		}
		// 利用者の設定に書いた物は、AI のプログラムが見つからなくても消せる
		for _, text := range r.afterRemove(rm) {
			fmt.Fprintf(r.out, "%s: %s\n", rm.name, text)
		}
	}
	if len(failed) > 0 {
		failures = append(failures, errors.New("these commands failed (fine if matomezu's plugin was not added to that AI program): "+strings.Join(failed, "; ")))
	}
	return errors.Join(failures...)
}
