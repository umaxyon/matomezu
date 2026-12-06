//go:build !windows

package ptyrun

import (
	"bytes"
	"context"
	"net"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

// lockedBuffer は、matomezu run が疑似端末に書いたバイトを受ける
type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func serveHost(t *testing.T, wait time.Duration) (*runner, *lockedBuffer, string) {
	t.Helper()
	socket := filepath.Join(t.TempDir(), "s")
	ln, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	out := &lockedBuffer{}
	h := &runner{ptmx: out, wait: wait}
	go h.serve(ln)
	return h, out, socket
}

// 入力を待っている会話には、括弧付きの貼り付けと Enter を書く。文の中の ESC・制御文字はキーとして効かないよう除き、打ったあとは次の頼みを重ねない
func TestTypeThroughSocket(t *testing.T) {
	h, out, socket := serveHost(t, 5*time.Second)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventIdle, "s1"); err != nil {
		t.Fatal(err)
	}
	got, err := Type(ctx, socket, "s1", "hello\r\nworld\x1b[201~\x03\x1b[A\tend")
	if err != nil || got != Delivered {
		t.Fatalf("idle: %s %v, want delivered", got, err)
	}
	if want := "\x1b[200~hello\nworld[201~[A\tend\x1b[201~\r"; out.String() != want {
		t.Errorf("typed %q, want %q", out.String(), want)
	}
	h.mu.Lock()
	phase := h.gate.Phase
	h.mu.Unlock()
	if phase != PhaseBusy {
		t.Errorf("phase after typing %q, want busy", phase)
	}
}

// 待っても打てなければ held と答え、何も書かない
func TestTypeHeld(t *testing.T) {
	_, out, socket := serveHost(t, 300*time.Millisecond)
	ctx := context.Background()
	if err := Notify(ctx, socket, EventTurn, "s1"); err != nil {
		t.Fatal(err)
	}
	if got, err := Type(ctx, socket, "s1", "x"); err != nil || got != Held {
		t.Errorf("busy: %s %v, want held", got, err)
	}
	if out.String() != "" {
		t.Errorf("typed %q while busy", out.String())
	}
}

// matomezu run のソケットは、親たちのうち近い物から探す。自分の物でないフォルダ・ソケットでないファイル・つながらないソケットは使わない
func TestFindSocket(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "run")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("unix", SocketPath(dir, 30))
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	if err := os.WriteFile(SocketPath(dir, 40), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	stale, err := net.Listen("unix", SocketPath(dir, 50))
	if err != nil {
		t.Fatal(err)
	}
	stale.(*net.UnixListener).SetUnlinkOnClose(false)
	stale.Close()
	ancestors := func(pids ...int) func() []int { return func() []int { return pids } }
	if got := FindSocket(dir, ancestors(50, 40, 30, 20)); got != SocketPath(dir, 30) {
		t.Errorf("FindSocket = %q, want the socket of 30", got)
	}
	if got := FindSocket(dir, ancestors(40, 20)); got != "" {
		t.Errorf("FindSocket = %q, want none", got)
	}
	if got := FindSocket(filepath.Join(dir, "missing"), func() []int { t.Error("walked the ancestors without the folder"); return nil }); got != "" {
		t.Errorf("FindSocket without the folder = %q", got)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if got := FindSocket(dir, ancestors(30)); got != "" {
		t.Errorf("FindSocket in a folder others can read = %q, want none", got)
	}
}
