package desktop

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/user"
	"time"

	"golang.org/x/sys/windows"
)

// pipeBusyWait は、パイプの空きが無いとき、もう一度開くまでの間
const pipeBusyWait = 50 * time.Millisecond

// dialDaemon は、フォルダ root の daemon の名前付きパイプにつなぐ（パイプの持ち主が利用者本人のときだけ）
func dialDaemon(ctx context.Context, root string) (net.Conn, error) {
	me, err := user.Current()
	if err != nil {
		return nil, err
	}
	name := pipeName(root, me.Username)
	path, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return nil, err
	}
	for {
		// 読みと書きを同時にするので OVERLAPPED で開く。相手には、利用者の権限を使わせない（IDENTIFICATION）
		handle, err := windows.CreateFile(path, windows.GENERIC_READ|windows.GENERIC_WRITE, 0, nil, windows.OPEN_EXISTING,
			windows.FILE_FLAG_OVERLAPPED|windows.SECURITY_SQOS_PRESENT|windows.SECURITY_IDENTIFICATION, 0)
		if errors.Is(err, windows.ERROR_PIPE_BUSY) {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(pipeBusyWait):
				continue
			}
		}
		if err != nil {
			return nil, fmt.Errorf("open the pipe: %w", err)
		}
		if err := ownedBy(handle, me.Uid); err != nil {
			_ = windows.CloseHandle(handle)
			return nil, err
		}
		return pipeConn{os.NewFile(uintptr(handle), name)}, nil
	}
}

func ownedBy(handle windows.Handle, sid string) error {
	info, err := windows.GetSecurityInfo(handle, windows.SE_KERNEL_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return fmt.Errorf("owner of the pipe: %w", err)
	}
	owner, _, err := info.Owner()
	if err != nil {
		return fmt.Errorf("owner of the pipe: %w", err)
	}
	if owner.String() != sid {
		return errors.New("the pipe belongs to another user")
	}
	return nil
}

// pipeConn は、名前付きパイプを net.Conn として見せる
type pipeConn struct{ *os.File }

type pipeAddr struct{}

func (pipeAddr) Network() string { return "pipe" }
func (pipeAddr) String() string  { return "pipe" }

func (pipeConn) LocalAddr() net.Addr  { return pipeAddr{} }
func (pipeConn) RemoteAddr() net.Addr { return pipeAddr{} }
