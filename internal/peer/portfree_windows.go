package peer

import (
	"net/netip"
	"syscall"
)

// portFree は、port が bind:port で空いているか。bind だけして閉じる（listen すると、規則の無いポートでファイアウォールのダイアログが出る）。
// 誤りはどれも塞がっているとする（Hyper-V などが取り置いた範囲の WSAEACCES も、待てないので塞がっている側）
func portFree(bind string, port int) bool {
	s, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, syscall.IPPROTO_TCP)
	if err != nil {
		return false
	}
	defer syscall.Closesocket(s)
	addr := &syscall.SockaddrInet4{Port: port} // bind が空なら 0.0.0.0
	if bind != "" {
		a, err := netip.ParseAddr(bind)
		if err != nil || !a.Is4() {
			return false
		}
		addr.Addr = a.As4()
	}
	return syscall.Bind(s, addr) == nil
}
