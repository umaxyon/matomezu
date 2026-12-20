package server

import (
	"net/url"
	"runtime"
	"strconv"
)

// HostOS は、ホストの動いている OS。同じ機で動く常駐（WSL と Windows の組など）を、画面のポートと合わせて見分けるために hello で名乗る
type HostOS string

const (
	HostOSWindows HostOS = "windows"
	HostOSWSL     HostOS = "wsl"
	HostOSMac     HostOS = "darwin"
	HostOSLinux   HostOS = "linux"
)

// hostOSOf は、このホストの OS（wsl なら WSL で動いている）
func hostOSOf(wsl bool) HostOS {
	if wsl {
		return HostOSWSL
	}
	return knownHostOS(HostOS(runtime.GOOS))
}

// knownHostOS は、名乗られた OS os（知らない値は空）
func knownHostOS(os HostOS) HostOS {
	switch os {
	case HostOSWindows, HostOSWSL, HostOSMac, HostOSLinux:
		return os
	}
	return ""
}

// screenPort は、このマシンの上の画面のポート（screenURL から。分からなければ 0）
func (h *Hub) screenPort() int {
	u := h.screenURL.Load()
	if u == nil {
		return 0
	}
	parsed, err := url.Parse(*u)
	if err != nil {
		return 0
	}
	port, err := strconv.Atoi(parsed.Port())
	if err != nil || port <= 0 || port > 65535 {
		return 0
	}
	return port
}
