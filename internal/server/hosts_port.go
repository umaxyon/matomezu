package server

// ホストどうしの入口と LAN の画面の入口のポート: 空いている番号を取り、保管庫に覚え、覚えた番号で待つ。入口の決まりは hosts.go

import (
	"errors"
	"fmt"
	"net"
	"os"
	"slices"
	"strconv"

	"github.com/umaxyon/matomezu/internal/firewall"
)

// RepickHostPort は、覚えたポートがほかに使われているとき（このホストでも、WSLプロキシの待つ Windows でも）、空いている番号を取り直して開き、
// その番号を覚える（利用者が［別のポートにする］を確かめたとき）。WSLプロキシにも、取り直した番号で待ち直すよう頼む
func (h *Hub) RepickHostPort() error {
	e := h.entrance.Load()
	if e == nil {
		return errors.New("there is no entrance for other hosts")
	}
	e.mu.Lock()
	rules := e.rules()
	e.mu.Unlock()
	if rules != nil {
		return h.repickWithFirewall(e)
	}
	e.mu.Lock()
	if e.closed || e.status.Failed != HostPortInUse {
		e.mu.Unlock()
		return errors.New("the kept port is not taken")
	}
	was := e.status
	if e.srv != nil {
		e.closeSrv(h)
	}
	e.config.Port = 0
	e.open(h)
	now := e.status
	e.mu.Unlock()
	h.tellHostStatus(was, now)
	h.followReverse(e)
	h.kickHostEntrance()
	return nil
}

// rulePort は、規則を付ける入口のポート。まだ覚えていなければ、空いている番号を取って覚える（LAN で待つ前に規則を作るため。e.mu を持たずに呼ぶ）。
// NAT の WSL では Windows でも空いているか WSLプロキシに確かめるので、そのあいだは e.mu を放す。そのあいだにほかが覚えたら、その番号
func (e *hostEntrance) rulePort() (int, error) {
	e.mu.Lock()
	if e.config.Port != 0 {
		defer e.mu.Unlock()
		return e.config.Port, nil
	}
	free := windowsPortFree(e.rules())
	e.mu.Unlock()
	port, err := freePortAlso(free)
	if err != nil {
		return 0, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.config.Port != 0 {
		return e.config.Port, nil
	}
	e.keepPort(port)
	return port, nil
}

// screenRulePort は、規則を付ける LAN の画面の入口のポート（用意していなければ 0）。まだ覚えていなければ、ホストどうしの入口のポート host でない空いている番号を取って覚える（rulePort と同じ。e.mu を持たずに呼ぶ）
func (e *hostEntrance) screenRulePort(host int) (int, error) {
	e.mu.Lock()
	c := e.screenConfig
	if c == nil || c.Port != 0 {
		defer e.mu.Unlock()
		if c == nil {
			return 0, nil
		}
		return c.Port, nil
	}
	rules := e.rules()
	e.mu.Unlock()
	port, err := freeScreenPort(rules, host)
	if err != nil {
		return 0, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if c.Port != 0 {
		return c.Port, nil
	}
	e.keepScreenPort(port)
	return port, nil
}

// freeScreenPort は、LAN の画面の入口に使える空いている番号（freePortAlso の番号のうち、ホストどうしの入口のポート host と not のどれでもない物）
func freeScreenPort(rules firewall.Rules, host int, not ...int) (int, error) {
	free := windowsPortFree(rules)
	return freePortAlso(func(p int) (bool, error) {
		if p == host || slices.Contains(not, p) {
			return false, nil
		}
		if free == nil {
			return true, nil
		}
		return free(p)
	})
}

// keepScreenPort は、LAN の画面の入口のポートを port にして覚える（e.mu を持って呼ぶ。keepPortIn）
func (e *hostEntrance) keepScreenPort(port int) {
	c := e.screenConfig
	keepPortIn(&c.Port, c.SavePort, port, "the port of the screen entrance")
}

// keepPort は、入口のポートを port にして覚える（e.mu を持って呼ぶ。keepPortIn）
func (e *hostEntrance) keepPort(port int) {
	keepPortIn(&e.config.Port, e.config.SavePort, port, "the port")
}

// keepPortIn は、ポート port を kept に入れ、save（nil なら覚えない）で保存する。保存できなくても、この起動の間は kept の番号を使う（ログに what を書く）
func keepPortIn(kept *int, save func(int) error, port int, what string) {
	if save != nil {
		if err := save(port); err != nil {
			fmt.Fprintln(os.Stderr, "hosts: could not keep "+what+":", err)
		}
	}
	*kept = port
}

// listenKept は、入口の網で、覚えたポート kept（0 なら空いている番号）で待つ。取れた番号は 0 の kept に keep で覚える。
// 待てなければ、様子に出す番号（覚えた番号。0 なら出さない）と、開けなかった理由を返す（e.mu を持って呼ぶ。入口と LAN の画面の入口で同じ）
func (e *hostEntrance) listenKept(kept int, keep func(int), what string) (ln net.Listener, port int, failed HostFailed) {
	bind := ""
	if e.config.Loopback {
		bind = "127.0.0.1"
	}
	ln, err := net.Listen(e.network(), net.JoinHostPort(bind, strconv.Itoa(kept)))
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not open "+what+":", err)
		if kept != 0 {
			return nil, kept, HostPortInUse
		}
		return nil, 0, HostListen
	}
	port = ln.Addr().(*net.TCPAddr).Port
	if kept == 0 {
		keep(port)
	}
	return ln, port, ""
}

// windowsPortFree は、NAT の WSL で、ポートが Windows で空いているか WSLプロキシに確かめる物（rules が WSLプロキシの規則のときだけ。ほかは nil）
func windowsPortFree(rules firewall.Rules) func(port int) (bool, error) {
	if r, ok := rules.(wslRules); ok {
		return r.link.PortFree
	}
	return nil
}

// freePortTries は、freePortAlso が Windows で塞がった番号を取り直す上限
const freePortTries = 20

// freePortAlso は、このホストで空いていて、free が空いていると答える番号（NAT の WSL では、WSL と Windows の両方で空いている番号。free が nil なら freePort）。
// freePortTries 回取っても塞がっていれば、最後に取った番号。free が答えられなければ（WSLプロキシが終わった）、そのとき取った番号
func freePortAlso(free func(port int) (bool, error)) (int, error) {
	return pickPort(freePort, free, freePortTries)
}

// pickPort は、pick で取った番号を free に確かめ、空いていなければ tries 回まで取り直す（freePortAlso の中身。テストは pick と free を差し替える）
func pickPort(pick func() (int, error), free func(port int) (bool, error), tries int) (int, error) {
	port, err := pick()
	if err != nil || free == nil {
		return port, err
	}
	for i := 1; ; i++ {
		ok, err := free(port)
		if err != nil || ok || i >= tries {
			return port, nil
		}
		if port, err = pick(); err != nil {
			return 0, err
		}
	}
}

// freePort は、空いているポートの番号（127.0.0.1 で取るので、LAN で待たず、ダイアログを出さない）
func freePort() (int, error) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port, nil
}
