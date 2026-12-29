package desktop

import (
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 見張りの出力を読むのは Grok。通常の知らせとは違い、利用者に対処を伝えてもらう。
const watchWaitingText = "matomezu: Tell the user in their language that the matomezu watch cannot connect to the daemon, so notices cannot arrive. " +
	"Ask them to check that the daemon is running. If they use Auto-Review in WSL, ask them to add `" + WatchCommand +
	"` to Settings > Agents > Command Allowlist, stop this watch and join again in a new conversation. " +
	"This watch is still retrying. Do not change settings or start another watch."

// watchWaitingAfter は、初回の接続を待ち、watchWaitingText を書くまでの間
const watchWaitingAfter = 30 * time.Second

// WakingDeliverer は、決まり文を 1 行書いて会話を起こす。most 回目には、終わりの文 endsText を書き添える（そのあと watch を終える）
type WakingDeliverer struct {
	mu       sync.Mutex
	waiting  *time.Timer
	out      io.Writer
	endsText string
	most     int
	woken    int
}

// NewWakingDeliverer は、out に書き、WatchMost 回で終える WakingDeliverer を作る
func NewWakingDeliverer(out io.Writer, endsText string) *WakingDeliverer {
	return &WakingDeliverer{out: out, endsText: endsText, most: WatchMost}
}

// WaitForConnection は、初回の接続だけを待つ。案内も Grok が出力で起きる回数に含める。
func (d *WakingDeliverer) WaitForConnection() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.waiting = time.AfterFunc(watchWaitingAfter, func() {
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.waiting != nil {
			d.waiting = nil
			d.wake(watchWaitingText)
		}
	})
}

// StopWaiting は、接続を待つのをやめる（つながったときと、watch を終えるとき）
func (d *WakingDeliverer) StopWaiting() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.waiting != nil {
		d.waiting.Stop()
		d.waiting = nil
	}
}

// Deliver は、知らせがある事だけを書いて会話を起こす（中身は、AI の次の呼び出しの結果で渡る）
func (d *WakingDeliverer) Deliver() agentio.Result {
	// 接続時の処理は別の goroutine で、最初の知らせが先に来ることもある。
	d.StopWaiting()
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.wake(aiwire.WakeCallText)
}

// wake は mu を持って呼ぶ。
func (d *WakingDeliverer) wake(line string) agentio.Result {
	if d.woken+1 >= d.most {
		line += " " + d.endsText
	}
	if _, err := fmt.Fprintln(d.out, line); err != nil {
		return agentio.Failed
	}
	d.woken++
	return agentio.Woken
}

// Enough は、起こす回数の上限に達したか
func (d *WakingDeliverer) Enough() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.woken >= d.most
}
