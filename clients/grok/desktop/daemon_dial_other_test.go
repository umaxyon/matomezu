//go:build !windows

package desktop

import (
	"net"
	"os"
	"path/filepath"
	"testing"
)

// アプリのフォルダのソケットに、利用者のホームのフォルダからつながる
func TestUserDaemonDialsTheSocket(t *testing.T) {
	home, err := os.MkdirTemp("", "gd") // t.TempDir は長く、ソケットの場所の長さの上限を超えることがある
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(home) })
	if err := os.MkdirAll(appDir(home), 0o700); err != nil {
		t.Fatal(err)
	}
	socket, err := net.Listen("unix", filepath.Join(appDir(home), "daemon.sock"))
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeDaemon{status: sessionIdle}
	f.serveOn(t, socket)
	if _, err := UserDaemon(home).session(t.Context(), "C"); err != nil {
		t.Error(err)
	}
}
