//go:build !windows

package peer

import (
	"errors"
	"syscall"
)

// PortTaken は、待ち受けるポートをほかが使っていて取れない OS の誤りか
func PortTaken(err error) bool { return errors.Is(err, syscall.EADDRINUSE) }
