//go:build !windows

package peer

// lanInterfaces は、Windows のほかでは絞らない（nil）
func lanInterfaces() map[int]bool { return nil }
