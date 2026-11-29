//go:build !windows

package peer

import (
	"net"
	"strconv"
)

// portFree は、port が bind:port で空いているか（WSLプロキシは Windows で走るので、ほかの OS ではテストのためだけ。待ってすぐ閉じる）
func portFree(bind string, port int) bool {
	ln, err := net.Listen("tcp4", net.JoinHostPort(bind, strconv.Itoa(port)))
	if err != nil {
		return false
	}
	_ = ln.Close()
	return true
}
