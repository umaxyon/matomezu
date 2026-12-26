//go:build !windows

package desktop

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"syscall"
)

// dialDaemon は、フォルダ root の daemon の Unix ソケットにつなぐ（ソケットの持ち主が利用者本人のときだけ）
func dialDaemon(ctx context.Context, root string) (net.Conn, error) {
	path := filepath.Join(root, "daemon.sock")
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if stat, ok := info.Sys().(*syscall.Stat_t); !ok || int(stat.Uid) != os.Getuid() {
		return nil, errors.New("the socket belongs to another user")
	}
	return (&net.Dialer{}).DialContext(ctx, "unix", path)
}
