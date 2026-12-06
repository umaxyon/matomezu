//go:build linux

package ptyhost

import (
	"bytes"
	"context"
	"net"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/creack/pty"
)

// ソケットの頼みで、入力を待っている会話にだけ、括弧付きの貼り付けと Enter を疑似端末の中へ書く。打ったあとは、次の頼みを重ねない
func TestTypeThroughSocket(t *testing.T) {
	// 中のプログラムは、受けたバイトを行の編集を通さずにそのまま返す
	cmd := exec.Command("sh", "-c", "stty raw -echo; exec cat")
	ptmx, err := pty.Start(cmd)
	if err != nil {
		t.Skip("no pty:", err)
	}
	defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait(); ptmx.Close() }()
	var mu sync.Mutex
	var out bytes.Buffer
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := ptmx.Read(buf)
			mu.Lock()
			out.Write(buf[:n])
			mu.Unlock()
			if err != nil {
				return
			}
		}
	}()

	time.Sleep(300 * time.Millisecond) // stty が効くのを待つ

	socket := filepath.Join(t.TempDir(), "s")
	ln, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	h := &host{ptmx: ptmx}
	go h.serve(ln)
	ctx := context.Background()

	if err := Notify(ctx, socket, EventTurn, "s1"); err != nil {
		t.Fatal(err)
	}
	short, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if got, _ := Type(short, socket, "s2", "x"); got != Absent {
		t.Errorf("other conversation: %s, want absent", got)
	}
	if err := Notify(ctx, socket, EventIdle, "s1"); err != nil {
		t.Fatal(err)
	}
	got, err := Type(short, socket, "s1", "hello\nworld")
	if err != nil || got != Delivered {
		t.Fatalf("idle: %s %v, want delivered", got, err)
	}
	if h.gate.Phase != PhaseBusy {
		t.Errorf("phase after typing %q, want busy", h.gate.Phase)
	}
	want := "\x1b[200~hello\nworld\x1b[201~\r"
	end := time.Now().Add(5 * time.Second)
	for {
		mu.Lock()
		seen := out.String()
		mu.Unlock()
		if strings.Contains(seen, want) {
			break
		}
		if time.Now().After(end) {
			t.Fatalf("typed bytes %q do not contain %q", seen, want)
		}
		time.Sleep(50 * time.Millisecond)
	}
}
