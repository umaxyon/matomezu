package main

// 利用者が端末で打ったかの見分けと、端末の利用者に訊く所

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"

	"golang.org/x/term"
)

// terminalIO は、端末の利用者とやり取りする口（テストで差し替える）。on は、利用者が端末で打ったか
type terminalIO struct {
	on  func() bool
	in  io.Reader
	out io.Writer
}

// userTerminal は、利用者だけが打てるコマンドの口: 端末で、AI のプログラムから起動されていないときだけ通す
func userTerminal() terminalIO {
	return terminalIO{on: byUser, in: os.Stdin, out: os.Stdout}
}

// byUser は、利用者が端末で打ったか: 標準入力と標準出力がどちらも端末で、親のどれも AI のプログラムでない。
// 取り違えて打つのを断る物で、同じ OS の利用者のプログラムを締め出す物ではない
func byUser() bool {
	if !term.IsTerminal(int(os.Stdin.Fd())) || !term.IsTerminal(int(os.Stdout.Fd())) {
		return false
	}
	return !underAIProgram(os.Getpid(), procTableNow(), isAIProcess)
}

// isAIProcess は、名前 name のプロセス pid が、どれかの AI のプログラムか
func isAIProcess(pid int, name string) bool {
	return slices.ContainsFunc(aiProcesses, func(is func(int, string) bool) bool { return is(pid, name) })
}

// aiProcesses は、AI のプログラムごとの、そのプロセスかの見分け（aiClients から init で写す。aiClients が askYes を名指すので、直に読むと初期化が輪になる）
var aiProcesses []func(pid int, name string) bool

func init() {
	for _, c := range aiClients {
		aiProcesses = append(aiProcesses, c.isProcess)
	}
}

// errNotTerminal は、利用者だけが打てるコマンドを、端末でない所か、AI のプログラムの下（AI のプログラムが開いた端末も）から打った
var errNotTerminal = errors.New("only you can run this command: run it in a terminal you opened yourself, not one an AI program started")

// askYes は、端末の利用者に question を訊き、はいか（Enter だけの答えははい。答えの行が終わる前に入力が終わったら、いいえ。利用者が端末で打ったのでなければ訊かずにいいえ）
func askYes(question string) bool {
	return userTerminal().askYes(question)
}

func (t terminalIO) askYes(question string) bool { return t.ask(question, true) }

// ask は、端末の利用者に question を訊き、はいか。Enter だけの答えは enter（戻せない事を訊くなら偽にし、question の終わりを [y/N] にする）
func (t terminalIO) ask(question string, enter bool) bool {
	if !t.on() {
		return false
	}
	fmt.Fprint(t.out, question)
	answer, err := bufio.NewReader(t.in).ReadString('\n')
	if err != nil {
		return false
	}
	answer = strings.ToLower(strings.TrimSpace(answer))
	if answer == "" {
		return enter
	}
	return answer == "y" || answer == "yes"
}

// userOnly は、利用者だけが打てるコマンドの入口: 利用者が端末で打ったのでなければ errNotTerminal、question があれば訊いて、いいえなら ok が偽
func (t terminalIO) userOnly(question string) (ok bool, err error) {
	if !t.on() {
		return false, errNotTerminal
	}
	if question == "" {
		return true, nil
	}
	return t.askYes(question), nil
}
