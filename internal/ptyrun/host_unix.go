//go:build !windows

package ptyrun

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/creack/pty"
	"golang.org/x/term"
)

// submitDelay は、貼り付けてから Enter を送るまでの間（AI のプログラムが貼り付けを読み終えるのを待つ）
const submitDelay = 100 * time.Millisecond

// outputDrain は、AI のプログラムが終わってから、画面に残りの出力を書き終えるのを待つ上限
const outputDrain = 2 * time.Second

// runner は、matomezu run の動いている間の覚え（疑似端末・打ってよいかの覚え）
type runner struct {
	mu   sync.Mutex // gate と、疑似端末への書き込み
	gate Gate
	ptmx io.Writer
	wait time.Duration // 打てるようになるのを待つ上限（TypeWait）
}

// Run は、args（実行ファイルと引数）を疑似端末の中で起動し、終わるまで利用者の端末と素通しする。
// ソケットは置き場 dir に置く。返すのは AI のプログラムの終わりの値
func Run(args []string, dir string) (int, error) {
	in := os.Stdin
	if !term.IsTerminal(int(in.Fd())) || !term.IsTerminal(int(os.Stdout.Fd())) {
		return 1, errors.New("matomezu run needs a terminal")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return 1, err
	}
	if err := ownDir(dir); err != nil {
		return 1, err
	}
	socket := SocketPath(dir, os.Getpid())
	_ = os.Remove(socket) // 同じプロセス id で前に動いた matomezu run の残り
	ln, err := net.Listen("unix", socket)
	if err != nil {
		return 1, err
	}
	defer os.Remove(socket)
	defer ln.Close()

	cmd := exec.Command(args[0], args[1:]...)
	ptmx, err := pty.StartWithSize(cmd, size(in))
	if err != nil {
		return 1, err
	}
	defer ptmx.Close()
	h := &runner{ptmx: ptmx, wait: TypeWait}

	old, err := term.MakeRaw(int(in.Fd()))
	if err != nil {
		_ = cmd.Process.Kill()
		return 1, err
	}
	defer term.Restore(int(in.Fd()), old)

	winch := make(chan os.Signal, 1)
	signal.Notify(winch, syscall.SIGWINCH)
	defer signal.Stop(winch)
	go func() {
		for range winch {
			_ = pty.InheritSize(in, ptmx)
		}
	}()
	// 端末を閉じた・止めるよう頼まれたときは、AI のプログラムに回し、その終わりを待って片付ける
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGHUP, syscall.SIGTERM)
	defer signal.Stop(stop)
	go func() {
		for s := range stop {
			_ = cmd.Process.Signal(s)
		}
	}()
	go h.serve(ln)
	drained := make(chan struct{})
	go func() {
		_, _ = io.Copy(os.Stdout, ptmx)
		close(drained)
	}()
	go h.keys(in)

	err = cmd.Wait()
	select {
	case <-drained:
	case <-time.After(outputDrain):
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode(), nil
	}
	if err != nil {
		return 1, err
	}
	return 0, nil
}

// ownedBySelf は、st がこのプロセスの利用者の物か
func ownedBySelf(st os.FileInfo) bool {
	sys, ok := st.Sys().(*syscall.Stat_t)
	return ok && int(sys.Uid) == os.Getuid()
}

func size(f *os.File) *pty.Winsize {
	s, err := pty.GetsizeFull(f)
	if err != nil {
		return nil
	}
	return s
}

// keys は、利用者の端末の入力を下書きの覚えに通してから、疑似端末に書く
func (h *runner) keys(in *os.File) {
	buf := make([]byte, 4096)
	for {
		n, err := in.Read(buf)
		if n > 0 {
			h.mu.Lock()
			h.gate.Keys(buf[:n], time.Now())
			_, werr := h.ptmx.Write(buf[:n])
			h.mu.Unlock()
			if werr != nil {
				return
			}
		}
		if err != nil {
			return
		}
	}
}

// serve は、ソケットの頼みを受ける
func (h *runner) serve(ln net.Listener) {
	for {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		go h.handle(conn)
	}
}

func (h *runner) handle(conn net.Conn) {
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	line, err := bufio.NewReader(conn).ReadBytes('\n')
	if err != nil {
		return
	}
	var req request
	if json.Unmarshal(line, &req) != nil {
		return
	}
	var got reply
	if req.Text != "" {
		got.Result = h.typeText(req.Session, req.Text)
	} else if req.Event != "" {
		h.mu.Lock()
		h.gate.Note(req.Event, req.Session)
		h.mu.Unlock()
	}
	b, _ := json.Marshal(got)
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, _ = conn.Write(append(b, '\n'))
}

// typeText は、打てるようになるまで h.wait まで待ち、CLIプロンプトに text を貼り付けて送る
func (h *runner) typeText(session, text string) Result {
	end := time.Now().Add(h.wait)
	for {
		h.mu.Lock()
		switch h.gate.Check(session, time.Now()) {
		case VerdictAbsent:
			h.mu.Unlock()
			return Absent
		case VerdictType:
			err := h.paste(text)
			if err == nil {
				// 送った文でターンが始まる（話しかけのフックが知らせる前に、次の頼みが重ねて打たないように）
				h.gate.Phase = PhaseBusy
			}
			h.mu.Unlock()
			if err != nil {
				return Held
			}
			return Delivered
		}
		h.mu.Unlock()
		if time.Now().After(end) {
			return Held
		}
		time.Sleep(200 * time.Millisecond)
	}
}

// paste は、text を括弧付きの貼り付けで書き、少し置いて Enter を送る（h.mu を持って呼ぶ）
func (h *runner) paste(text string) error {
	if _, err := h.ptmx.Write([]byte(string(pasteStart) + pasteText(text) + string(pasteEnd))); err != nil {
		return err
	}
	time.Sleep(submitDelay)
	_, err := h.ptmx.Write([]byte("\r"))
	return err
}
