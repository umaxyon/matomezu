package server

// ホストどうしの入口と Windows・Mac のファイアウォール: 許可を足し・取り消し、規則を読んで入口の様子を決める。入口の決まりは hosts.go

import (
	"errors"
	"fmt"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/firewall"
	"github.com/umaxyon/matomezu/internal/peer"
)

// repickWithFirewall は、Windows のファイアウォールの規則を空いている番号へ付け替え（UAC 1 回）、そろったらその番号を覚えて開く（開いていれば開き直す）。
// そろわなければポートは変えず、許可が効かない様子にする
func (h *Hub) repickWithFirewall(e *hostEntrance) error {
	e.fwMu.Lock()
	defer e.fwMu.Unlock()
	e.mu.Lock()
	rules := e.rules()
	if e.closed || rules == nil || (e.status.Failed != HostPortInUse && e.status.WSLProxy != peer.WSLProxyPortInUse) {
		e.mu.Unlock()
		return errors.New("the kept port is not taken")
	}
	from := e.config.Port
	e.mu.Unlock()
	to, err := freePortAlso(windowsPortFree(rules))
	if err != nil {
		return err
	}
	h.moveFirewallRule(e, rules, from, to, e.keepPort)
	return nil
}

// moveFirewallRule は、規則 rules を from から to へ付け替えて読み直し、to が許されたら keep(to) で覚える。そろわなければ覚えず、許可が効かない様子にする。
// 途中で WSLプロキシが終わったら、様子を変えない（lostWSLProxy）。e.fwMu を持ち、e.mu を持たずに呼ぶ（入口と LAN の画面の入口の取り直しで同じ）
func (h *Hub) moveFirewallRule(e *hostEntrance, rules firewall.Rules, from, to int, keep func(int)) {
	moved := rules.Move(from, to)
	r, read := rules.Read()
	if h.lostWSLProxy(e, moved, read) {
		return
	}
	ok := moved == nil && read == nil && firewall.Decide(r, to, false) == firewall.Allowed
	e.mu.Lock()
	if ok {
		keep(to)
	}
	e.changedFirewall(!ok, r, read)
	e.mu.Unlock()
	h.kickHostEntrance()
}

// SetFirewall は、Windows のファイアウォールで、入口のポートを許可するか取り消す（UAC 1 回。利用者が答えるまで返らない）。
// 許可して規則がそろわなければ、許可が効かない様子にする。取り消せなければ、読んだ規則のまま（許可のまま）
func (h *Hub) SetFirewall(allow bool) error {
	e := h.entrance.Load()
	if e == nil {
		return errors.New("there is no firewall to set")
	}
	e.fwMu.Lock()
	defer e.fwMu.Unlock()
	e.mu.Lock()
	rules := e.rules()
	e.mu.Unlock()
	if rules == nil {
		return errors.New("there is no firewall to set")
	}
	port, err := e.rulePort()
	if err != nil {
		return err
	}
	ports := []int{port}
	screenPort, err := e.screenRulePort(port)
	if err != nil {
		return err
	}
	if screenPort != 0 {
		ports = append(ports, screenPort)
	}
	// 1 回の許可で、ホストどうしの入口と LAN の画面の入口の両方のポートを許可する（どちらを使うかに関係なく）
	var done error
	if allow {
		done = rules.Allow(ports...)
	} else {
		done = rules.Deny(ports...)
	}
	r, read := rules.Read()
	if h.lostWSLProxy(e, done, read) {
		return nil
	}
	if done != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not change the firewall rules:", done)
	}
	failed := allow && (done != nil || read != nil || slices.ContainsFunc(ports, func(p int) bool { return firewall.Decide(r, p, false) != firewall.Allowed }))
	e.mu.Lock()
	e.changedFirewall(failed, r, read)
	e.mu.Unlock()
	h.kickHostEntrance()
	return nil
}

// changedFirewall は、規則を変えて読み直した結果を様子にする（e.mu を持って呼ぶ）。開け閉めは呼ぶ側が kick で頼む
func (e *hostEntrance) changedFirewall(failed bool, r firewall.Reading, read error) {
	e.fwFailed = failed
	e.fwGen++
	e.fwReread = false
	if read != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not read the firewall rules:", read)
		e.fwState = firewall.Ineffective
		if e.screenConfig != nil {
			e.fwScreen = firewall.Ineffective
		}
		return
	}
	e.fwState = firewall.Decide(r, e.config.Port, failed)
	e.fwScreen = e.decideScreen(r, failed)
}

// decideScreen は、読んだ規則 r から、LAN の画面の入口のポートの様子を決める（e.mu を持って呼ぶ。用意していない・ポートを覚えていなければ ""）
func (e *hostEntrance) decideScreen(r firewall.Reading, failed bool) firewall.State {
	if e.screenConfig == nil || e.screenConfig.Port == 0 {
		return ""
	}
	return firewall.Decide(r, e.screenConfig.Port, failed)
}

// lostWSLProxy は、頼みの途中で WSLプロキシが終わって運べなかったか（errs のどれか）。運べなかったら、規則の様子を変えずに、
// 立ち直ったら読み直すよう覚える（Windows では、昇格した PowerShell が走り切って規則ができていることがある。許可が効かない様子にしない）
func (h *Hub) lostWSLProxy(e *hostEntrance, errs ...error) bool {
	for _, err := range errs {
		if errors.Is(err, peer.ErrWSLProxyClosed) {
			e.mu.Lock()
			e.fwReread = true
			e.mu.Unlock()
			h.kickHostEntrance()
			return true
		}
	}
	return false
}

// rereadFirewall は、次の開け閉めで規則を読み直すよう知らせる（待たない）
func (h *Hub) rereadFirewall() {
	e := h.entrance.Load()
	if e == nil || (e.config.Firewall == nil && e.config.WSLProxy == nil && e.config.MacFirewall == nil) {
		return
	}
	e.mu.Lock()
	e.fwReread = true
	e.macRead = false
	e.mu.Unlock()
	h.kickHostEntrance()
}

// refreshMacFirewall は、Mac のファイアウォールを読めて、LAN で待つ物が要り、まだ読んでいなければ（読み直しを頼まれていれば）、読んで様子を覚える（e.mu を持たずに呼ぶ）
func (e *hostEntrance) refreshMacFirewall(lan bool) {
	read := e.config.MacFirewall
	e.mu.Lock()
	if read == nil || !lan {
		e.macRead, e.macState = false, ""
		e.mu.Unlock()
		return
	}
	need := !e.macRead
	e.macRead = true
	e.mu.Unlock()
	if !need {
		return
	}
	st := read()
	e.mu.Lock()
	e.macState = st
	e.mu.Unlock()
}

// refreshFirewall は、規則を読み書きでき、まだ読んでいないか読み直しを頼まれていれば、規則を読んで様子を覚える（e.mu を持たずに呼ぶ。読むのに 1〜2 秒かかる）。
// 読むあいだに規則を変えたら（fwGen が進んだら）、読んだ物は捨てる。WSLプロキシが終わって読めなければ、前の様子のまま（立ち直ったら読み直す）
func (e *hostEntrance) refreshFirewall() {
	e.mu.Lock()
	rules := e.rules()
	need, gen := rules != nil && (e.fwState == "" || e.fwReread), e.fwGen
	if need {
		e.fwReread = false
	}
	e.mu.Unlock()
	if !need {
		return
	}
	st, screen, ok := e.readFirewall(rules)
	if !ok {
		return
	}
	e.mu.Lock()
	if e.fwGen == gen {
		e.fwState, e.fwScreen = st, screen
	}
	e.mu.Unlock()
}

// readFirewall は、規則を読んで、ホストどうしの入口と LAN の画面の入口のポートについての様子を決める（e.mu を持たずに呼ぶ）。読めなければ効かない様子。
// WSLプロキシが終わって読めなかったら、偽を返す
func (e *hostEntrance) readFirewall(rules firewall.Rules) (host, screen firewall.State, ok bool) {
	port, err := e.rulePort()
	if err == nil {
		_, err = e.screenRulePort(port)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not pick a port:", err)
		return firewall.Ineffective, firewall.Ineffective, true
	}
	r, err := rules.Read()
	if errors.Is(err, peer.ErrWSLProxyClosed) {
		e.mu.Lock()
		e.fwReread = true
		e.mu.Unlock()
		return "", "", false
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not read the firewall rules:", err)
		if e.screenConfig != nil {
			screen = firewall.Ineffective
		}
		return firewall.Ineffective, screen, true
	}
	return firewall.Decide(r, port, e.fwFailed), e.decideScreen(r, e.fwFailed), true
}
