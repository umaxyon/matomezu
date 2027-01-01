package main

import (
	"errors"
	"fmt"
	"os"
	"runtime"
	"time"

	grokdesktop "github.com/umaxyon/matomezu/clients/grok/desktop"
)

// grokAllows は、Grok Build のアプリの設定に、matomezu の MCP 公開ツールを呼ぶ許可を出し入れする物
type grokAllows struct {
	list   grokdesktop.Allowlist
	usable bool                 // list に書いてよい OS か
	open   func() (bool, error) // アプリが開いているか
	settle time.Duration        // 利用者が終えたと答えたあと、アプリが消えるのを待つ長さ
}

func userGrokAllows(a grokdesktop.App) grokAllows {
	list, usable := a.Allowlist(runtime.GOOS)
	return grokAllows{list: list, usable: usable, open: grokdesktop.Open, settle: 5 * time.Second}
}

// offer は、matomezu の許可が無ければ ask で訊いてから足し、利用者に伝える文を返す（足さなければ、利用者が画面で足す手順）
func (g grokAllows) offer(ask func(question string) bool) string {
	if !g.usable {
		return grokdesktop.AllowText()
	}
	switch g.list.State() {
	case grokdesktop.AllowAll:
		return grokdesktop.AllowedNextText
	case grokdesktop.AllowNone:
	default:
		return grokdesktop.AllowText()
	}
	if !ask(grokdesktop.AllowAsk) {
		return grokdesktop.AllowText()
	}
	err := g.waitClosed(ask, grokdesktop.QuitToAllowAsk)
	if err == nil {
		// 待つ間に、アプリか利用者が設定を変えていることがある
		if g.list.State() == grokdesktop.AllowUnknown {
			return grokdesktop.AllowText()
		}
		err = g.list.Add()
	}
	if err != nil {
		if !errors.Is(err, grokdesktop.ErrOpen) {
			fmt.Fprintln(os.Stderr, "matomezu could not change the Grok Build settings:", err)
		}
		return grokdesktop.AllowText()
	}
	return grokdesktop.AllowedText + "\n" + grokdesktop.AllowedNextText
}

// forget は、matomezu の許可を消し、利用者に伝える文を返す（消す物が無ければ空）
func (g grokAllows) forget(ask func(question string) bool) []string {
	if !g.usable {
		return nil
	}
	has, err := g.list.Has()
	if err == nil && !has {
		return nil
	}
	if err == nil {
		err = g.waitClosed(ask, grokdesktop.QuitToForgetAsk)
	}
	if err == nil {
		err = g.list.Remove()
	}
	if err != nil {
		return []string{fmt.Sprintf(grokdesktop.AllowsStayText, err)}
	}
	return []string{grokdesktop.AllowsRemovedText}
}

// waitClosed は、アプリが開いていれば、ask で利用者に終えてもらう（終えたと答えても開いていれば、もう一度訊く。飛ばしたら grokdesktop.ErrOpen）
func (g grokAllows) waitClosed(ask func(question string) bool, question string) error {
	for settle := time.Duration(0); ; settle = g.settle {
		open, err := g.openAfter(settle)
		if err != nil || !open {
			return err
		}
		if !ask(question) {
			return grokdesktop.ErrOpen
		}
	}
}

// openAfter は、アプリが settle だけ待っても開いたままか
func (g grokAllows) openAfter(settle time.Duration) (bool, error) {
	for end := time.Now().Add(settle); ; time.Sleep(200 * time.Millisecond) {
		open, err := g.open()
		if err != nil || !open || !time.Now().Before(end) {
			return open, err
		}
	}
}
