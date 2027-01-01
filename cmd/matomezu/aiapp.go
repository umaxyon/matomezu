package main

import (
	"errors"
	"fmt"
	"io"
	"os"

	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
)

// aiApp は、端末のプログラムのプラグインとは別に部品を入れる、AI のプログラムのデスクトップアプリ
type aiApp struct {
	title     string
	exists    func() bool
	installed func() bool
	install   func() error
	remove    func() (removed bool, err error)
	ask       string // 初めて入れる前に利用者に訊く文
	// then は、入れたあとに、要る設定を yes で利用者に訊いて書き、利用者がアプリでする事を伝える文を返す
	then func(yes func(question string) bool) string
	// forget は、外したあとに、matomezu のためにアプリの設定に足した物を消し、利用者に伝える文を返す（消す物が無ければ空。nil なら何もしない）
	forget func(yes func(question string) bool) []string
}

// grokApp は、Grok Build のアプリ（ホームフォルダが分からなければ nil）
func grokApp() *aiApp {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	a := grokdesktop.App{Home: home}
	return &aiApp{
		title: "the " + grokprogram.Title + " app", exists: a.Exists, installed: a.Installed, install: a.Install, remove: a.Remove,
		ask: a.AskInstall(), then: userGrokAllows(a).offer, forget: userGrokAllows(a).forget,
	}
}

// appOf は、AI のプログラム c のデスクトップアプリ（部品を別に入れる物が無ければ nil）
func appOf(c aiClient) *aiApp {
	if c.app == nil {
		return nil
	}
	return c.app()
}

// present は、アプリが在るか、部品がもう入っているか
func (a *aiApp) present() bool { return a != nil && (a.exists() || a.installed()) }

// put は、アプリに部品を入れる。入っていなければ yes で利用者に訊き、installedOnly なら訊かずに、入れるコマンド command を伝えるだけにする。
// 入れたあとに要る設定は、allow で利用者に訊いて書く
func (a *aiApp) put(out io.Writer, installedOnly bool, command string, yes, allow func(question string) bool) error {
	had := a.installed()
	if !had && installedOnly {
		fmt.Fprintf(out, "matomezu can also be used in %s. To install it there: %s\n", a.title, command)
		return nil
	}
	if !had && !yes(a.ask) {
		return fmt.Errorf("matomezu was not installed in %s: run `%s` yourself in a terminal and answer yes", a.title, command)
	}
	if err := a.install(); err != nil {
		return fmt.Errorf("%s: %w", a.title, err)
	}
	fmt.Fprintf(out, "matomezu is installed in %s. Close the app and open it again to apply the change.\n", a.title)
	if !installedOnly {
		fmt.Fprintln(out, a.then(allow))
	}
	return nil
}

// change は、アプリで matomezu を使う・使わないを変える。アプリの部品には使う・使わないの切り替えが無いので、使わないなら外し、使うなら無い部品を入れる
// （named は利用者が AI のプログラムを名指したか。名指していなければ、訊かずに入れるコマンドを伝えるだけにする）
func (a *aiApp) change(out io.Writer, enabled, named bool, typed string, yes func(question string) bool) error {
	if !a.present() {
		return nil
	}
	again := "matomezu plugin enable " + typed
	if enabled {
		if a.installed() {
			return nil
		}
		// 許可を書いてよいのは、部品を入れ直すコマンドの中だけ
		return a.put(out, !named, again, yes, func(string) bool { return false })
	}
	text, err := a.takeOut()
	if err == nil && text != "" {
		fmt.Fprintf(out, "%s To use it there again: %s\n", text, again)
	}
	return err
}

// takeOut は、アプリから部品を消し、利用者に伝える文を返す（消す物が無ければ空）
func (a *aiApp) takeOut() (string, error) {
	if a == nil {
		return "", nil
	}
	removed, err := a.remove()
	if err != nil {
		return "", fmt.Errorf("matomezu could not be removed from %s: %w", a.title, err)
	}
	if !removed {
		return "", nil
	}
	return fmt.Sprintf("matomezu is removed from %s. If the app is open, close it and open it again to apply the change.", a.title), nil
}

// afterRemove は、端末のプログラムのプラグインを外したあとにアプリからも消し、利用者に伝える文を返す（消せなければその訳）
func (a *aiApp) afterRemove(yes func(question string) bool) []string {
	if a == nil {
		return nil
	}
	var told []string
	text, err := a.takeOut()
	if err != nil {
		text = err.Error()
	}
	if text != "" {
		told = append(told, text)
	}
	if a.forget != nil {
		told = append(told, a.forget(yes)...)
	}
	return told
}

// installWithApp は、端末のプログラムと、そのデスクトップアプリ app のうち、在る物に部品を入れる（片方を断っても、もう片方は入れる）。
// terminal は端末のプログラムに入れる物（プログラムが無ければ nil。missing はその訳）
func installWithApp(app *aiApp, terminal func() error, missing error, putApp func() error) error {
	if !app.present() {
		if terminal == nil {
			return missing
		}
		return terminal()
	}
	var failed error
	if terminal != nil {
		failed = terminal()
	}
	return errors.Join(failed, putApp())
}
