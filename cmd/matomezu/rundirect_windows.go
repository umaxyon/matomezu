package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"

	"github.com/umaxyon/matomezu/internal/ptyrun"
)

// startDirect は、command の AI のプログラムを、この端末をそのまま使う子として起動し、終わったらその終わりの値で終える。
// Ctrl+C と Ctrl+Break は子にも届くので、このプロセスは受けて捨てる（無視の設定にすると、子に継がれて効かなくなる）
func startDirect(command []string) error {
	path, err := lookOwnPath(command[0])
	if err != nil {
		return err
	}
	dropEntryEnv()
	cmd, err := ptyrun.Unwrapped(append([]string{path}, command[1:]...))
	if err != nil {
		return err
	}
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	signal.Notify(make(chan os.Signal, 1), os.Interrupt)
	err = cmd.Run()
	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		return fmt.Errorf("could not start %s: %w", path, err)
	}
	os.Exit(cmd.ProcessState.ExitCode())
	return nil
}
