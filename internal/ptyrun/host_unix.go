//go:build !windows

package ptyrun

import (
	"errors"
	"os"
	"os/exec"
	"os/signal"
	"syscall"

	"github.com/creack/pty"
	"golang.org/x/term"
)

// Runs は、matomezu run がこの OS で動くか
const Runs = true

// keyByKey は、疑似端末に書いた文が 1 字ずつのキーとして届くか（貼り付けの括弧が届く OS では偽）
const keyByKey = false

// MaxNotice は、一度に打つ起こす知らせの字数の上限（0 は上限なし）
const MaxNotice = 0

type unixChild struct {
	*os.File
	cmd *exec.Cmd
}

func startChild(args []string, cols, rows int) (child, error) {
	cmd := exec.Command(args[0], args[1:]...)
	var ws *pty.Winsize
	if cols > 0 && rows > 0 {
		ws = &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)}
	}
	ptmx, err := pty.StartWithSize(cmd, ws)
	if err != nil {
		return nil, err
	}
	return unixChild{ptmx, cmd}, nil
}

func (c unixChild) resize(int, int)  { _ = pty.InheritSize(os.Stdin, c.File) }
func (c unixChild) stop(s os.Signal) { _ = c.cmd.Process.Signal(s) }
func (c unixChild) ended()           {}
func (c unixChild) close()           { _ = c.File.Close() }

func (c unixChild) wait() (int, error) {
	err := c.cmd.Wait()
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode(), nil
	}
	if err != nil {
		return 1, err
	}
	return 0, nil
}

type unixConsole struct{}

func openConsole() (console, error) {
	if !term.IsTerminal(int(os.Stdin.Fd())) || !term.IsTerminal(int(os.Stdout.Fd())) {
		return nil, errNoTerminal
	}
	return unixConsole{}, nil
}

func (unixConsole) Read(b []byte) (int, error)  { return os.Stdin.Read(b) }
func (unixConsole) Write(b []byte) (int, error) { return os.Stdout.Write(b) }

func (unixConsole) raw() (func(), error) {
	old, err := term.MakeRaw(int(os.Stdin.Fd()))
	if err != nil {
		return nil, err
	}
	return func() { _ = term.Restore(int(os.Stdin.Fd()), old) }, nil
}

func (unixConsole) size() (cols, rows int) {
	s, err := pty.GetsizeFull(os.Stdin)
	if err != nil {
		return 0, 0
	}
	return int(s.Cols), int(s.Rows)
}

func (unixConsole) resized(f func()) func() {
	winch := make(chan os.Signal, 1)
	signal.Notify(winch, syscall.SIGWINCH)
	go func() {
		for range winch {
			f()
		}
	}()
	return func() { signal.Stop(winch) }
}

// onStop は、端末を閉じた・止めるよう頼まれたときに f を呼ぶ。止める関数を返す
func onStop(f func(os.Signal)) func() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGHUP, syscall.SIGTERM)
	go func() {
		for s := range stop {
			f(s)
		}
	}()
	return func() { signal.Stop(stop) }
}

// makeOwnDir は、dir を、この利用者だけが触れるフォルダとして作る（既にあれば確かめるだけ）
func makeOwnDir(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return ownDir(dir)
}

// onlyMine は、フォルダ dir（様子 st）が自分の物で、ほかの利用者が触れないか
func onlyMine(_ string, st os.FileInfo) bool {
	sys, ok := st.Sys().(*syscall.Stat_t)
	return ok && int(sys.Uid) == os.Getuid() && st.Mode().Perm()&0o077 == 0
}

// running は、プロセス id pid のプロセスが動いているか
func running(pid int) bool {
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}
