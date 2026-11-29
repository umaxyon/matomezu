package main

import (
	"errors"
	"os"
	"os/exec"
)

// watchChildEnv は、見張り役の watch が起こした子に付ける印（子は入れ替わりが要るとき、自分で起こさず終わりの値 watchReplacedExit で見張り役に返す）
const watchChildEnv = "MATOMEZU_WATCH_CHILD"

// watchReplacedExit は、子の watch が「新しい本体に入れ替わる」と見張り役に返す終わりの値
const watchReplacedExit = 75

// restartWatch は、watch を新しい本体 target で起動し直す。Windows には、このプロセスのまま起動し直す手が無いので、
// 最初の watch が見張り役になって子を起こして待ち、子が入れ替わりを返すたびに、今入っている本体で子を起こし直す（待つ親は 1 段だけ）。
// 子として動いているなら、見張り役に返して終える。起動できなければ戻る
func restartWatch(target string) {
	if os.Getenv(watchChildEnv) != "" {
		os.Exit(watchReplacedExit)
	}
	started := false
	for {
		cmd := exec.Command(target, os.Args[1:]...)
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		cmd.Env = append(os.Environ(), watchChildEnv+"=1")
		if err := cmd.Start(); err != nil {
			if !started {
				return
			}
			os.Exit(1)
		}
		started = true
		err := cmd.Wait()
		var exit *exec.ExitError
		switch {
		case err == nil:
			os.Exit(0)
		case errors.As(err, &exit) && exit.ExitCode() == watchReplacedExit:
			target = installedExecutable(target)
		case errors.As(err, &exit):
			os.Exit(exit.ExitCode())
		default:
			os.Exit(1)
		}
	}
}
