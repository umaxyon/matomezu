package main

// 利用者が端末で打ったかの見分けと、端末の利用者に訊く所。AI のプログラムが打つコマンドは端末につながらない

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

// byUser は、利用者が端末で打ったか: 標準入力と標準出力がどちらも端末で、親をたどって AI のプログラムに当たらない
func byUser() bool {
	if !term.IsTerminal(int(os.Stdin.Fd())) || !term.IsTerminal(int(os.Stdout.Fd())) {
		return false
	}
	_, name := hostProgram()
	return !slices.Contains(aiProgramNames, name)
}

// aiProgramNames は、AI のプログラムのコマンドの名前（aiClients から init で写す。aiClients が askYes を名指すので、直に読むと初期化が輪になる）
var aiProgramNames []string

func init() {
	for _, c := range aiClients {
		aiProgramNames = append(aiProgramNames, c.command())
	}
}

// errNotTerminal は、利用者だけが打てるコマンドを、端末でない所（AI のプログラムなど）から打った
var errNotTerminal = errors.New("only you can run this command: run it yourself in a terminal")

// askYes は、端末の利用者に question を訊き、はいか（空の答えははい。利用者が端末で打ったのでなければ訊かずにいいえ）
func askYes(question string) bool {
	return userTerminal().askYes(question)
}

func (t terminalIO) askYes(question string) bool {
	if !t.on() {
		return false
	}
	fmt.Fprint(t.out, question)
	answer, _ := bufio.NewReader(t.in).ReadString('\n')
	answer = strings.ToLower(strings.TrimSpace(answer))
	return answer == "" || answer == "y" || answer == "yes"
}

// userOnly は、利用者だけが打てるコマンドの入口: 端末でなければ errNotTerminal、question があれば訊いて、いいえなら ok が偽
func (t terminalIO) userOnly(question string) (ok bool, err error) {
	if !t.on() {
		return false, errNotTerminal
	}
	if question == "" {
		return true, nil
	}
	return t.askYes(question), nil
}
