package main

import (
	"fmt"
	"net/http"
	"os"

	"github.com/umaxyon/matomezu/internal/browser"
	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/home"
	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/server"
)

// setHost は、保管庫フォルダのホストの鍵（無ければ作る）と覚えたポートで、ホストどうしの入口を用意する（開くかは利用者の設定で常駐が決める）
func setHost(hub *server.Hub, h *home.Home) error {
	id, err := peer.LoadOrCreate(h.HostKeyPath())
	if err != nil {
		return err
	}
	port, err := h.ReadHostPort()
	if err != nil {
		return err
	}
	name, _ := os.Hostname()
	wsl := browser.OnWSL()
	proxy := wslProxyFor(wsl)
	dropWSLProxyForTest(&proxy)
	fw := firewall.ForThisOS()
	dropFirewallForTest(&fw)
	mac := firewall.MacForThisOS()
	dropMacFirewallForTest(&mac)
	hub.SetHostEntrance(server.HostConfig{Identity: id, Port: port, SavePort: h.WriteHostPort, OSHostName: name, WSL: wsl, Discover: true, WSLProxy: proxy, Firewall: fw, IPv4: fw != nil, MacFirewall: mac})
	return nil
}

// setLANScreen は、覚えたポートと保存した証明書で、LAN の画面の入口を用意する（開くかは利用者の設定で常駐が決める）
func setLANScreen(hub *server.Hub, h *home.Home, handler http.Handler) error {
	port, err := h.ReadScreenPort()
	if err != nil {
		return err
	}
	cert, err := h.ReadScreenCert()
	if err != nil {
		return err
	}
	hub.SetLANScreen(server.LANScreenConfig{Handler: handler, Port: port, SavePort: h.WriteScreenPort, Cert: cert, SaveCert: h.WriteScreenCert})
	return nil
}

// wslProxyFor は、WSLプロキシを立てる物（NAT の WSL のときだけ。ほかは nil）
func wslProxyFor(wsl bool) peer.WSLProxyLaunch {
	if !wsl {
		return nil
	}
	mode, err := wslNetworkingMode()
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: the WSL proxy is not used:", err)
		return nil
	}
	if mode != "nat" {
		return nil
	}
	return launchWSLProxy
}

// loopbackOnlyEnv は、常駐をこのマシンの中だけで使う印の環境変数（integration の常駐 scripts/integration-dev.ts が付ける）。
// 付いていれば、ホストの入口と LAN の画面を用意しない（ほかの保管庫から写したブックの、ペアリングしたホストへつなぎに行かない）
const loopbackOnlyEnv = "MATOMEZU_LOOPBACK_ONLY"

// loopbackOnly は、loopbackOnlyEnv が 1 か
func loopbackOnly() bool { return os.Getenv(loopbackOnlyEnv) == "1" }
