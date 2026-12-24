//go:build windows

package ptyrun

import (
	"io"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// openToOthers は、フォルダ dir を、ほかの利用者（Everyone）も読めるようにする
func openToOthers(t *testing.T, dir string) {
	t.Helper()
	if out, err := exec.Command("icacls", dir, "/grant", "*S-1-1-0:(R)").CombinedOutput(); err != nil {
		t.Fatalf("icacls: %v %s", err, out)
	}
}

// 疑似端末の中で起動したプロセスの出力と終わりの値が取れ、大きさを変えられる
func TestStartChild(t *testing.T) {
	c, err := startChild([]string{"cmd.exe", "/d", "/c", "echo hello-conpty& exit 7"}, 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	defer c.close()
	c.resize(100, 30)
	out := make(chan string)
	go func() {
		b, _ := io.ReadAll(c)
		out <- string(b)
	}()
	code, err := c.wait()
	if err != nil || code != 7 {
		t.Errorf("wait = %d, %v, want 7", code, err)
	}
	c.ended()
	select {
	case got := <-out:
		if !strings.Contains(got, "hello-conpty") || ownResize.MatchString(got) {
			t.Errorf("output = %q", got)
		}
	case <-time.After(10 * time.Second):
		t.Error("the output did not end")
	}
}
