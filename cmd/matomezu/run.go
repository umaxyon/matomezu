package main

// matomezu run <AI の名前>: AI のプログラムを matomezu の疑似端末の中で起動する（中身は internal/ptyhost、AI ごとの事情は clients/<AI の名前>）。
// 中のフックは、疑似端末の主にターンの様子を知らせ、渡すコマンドは、起こす知らせを主に頼んで入力欄に打たせる

import (
	"context"
	"fmt"
	"os"
	"time"

	codexprogram "github.com/umaxyon/matomezu/clients/codex/program"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/ptyhost"
)

type runCmd struct {
	Program string   `arg:"" enum:"codex" help:"The AI program to start: codex."`
	Args    []string `arg:"" optional:"" passthrough:"" help:"The AI program's own options and arguments, passed to it as they are."`
}

// Run は、AI のプログラムを疑似端末の中で起動し、終わったらその終わりの値で終える
func (c runCmd) Run() error {
	var args []string
	switch c.Program {
	case "codex":
		args = codexprogram.RunCommand(c.Args)
	default:
		return fmt.Errorf("matomezu run does not know %q", c.Program)
	}
	dir, err := home.RunDir()
	if err != nil {
		return err
	}
	code, err := ptyhost.Run(args, dir)
	if err != nil {
		return err
	}
	os.Exit(code)
	return nil
}

// runHostSocket は、このプロセスが matomezu run の疑似端末の中で動いているなら、その主のソケットのパス（でなければ空）。
// 親をたどって、主のソケットがあるプロセスを探す（環境変数は使わない。internal/ptyhost の wire.go）。置き場が無ければ、たどらずに空
func runHostSocket() string {
	dir, err := home.RunDir()
	if err != nil {
		return ""
	}
	return ptyhost.FindSocket(dir, func() []int { return ancestorPIDs(os.Getpid(), osProcTable) })
}

// ancestorPIDs は、プロセス self の親たち（近い順）。親が子より後に起動した（プロセス id が使い回された）所で止める
func ancestorPIDs(self int, table procTable) []int {
	child, ok := table(self)
	if !ok {
		return nil
	}
	var pids []int
	for range maxAncestry {
		parent := child.parent
		if parent <= 1 {
			break
		}
		p, ok := table(parent)
		if !ok || p.started > child.started {
			break
		}
		pids = append(pids, parent)
		child = p
	}
	return pids
}

// runNotify は、疑似端末の中なら、フックの出来事 event（セッション id session）を主に知らせる（主に届かなくても黙って続ける）
func runNotify(event, session string) {
	socket := runHostSocket()
	if socket == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = ptyhost.Notify(ctx, socket, ptyhost.Event(event), session)
}
