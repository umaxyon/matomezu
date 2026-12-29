package desktop

import (
	"bytes"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

const testEnds = "ends."

func TestWakingDelivererEndsAfterItsMost(t *testing.T) {
	var out bytes.Buffer
	d := &WakingDeliverer{out: &out, endsText: testEnds, most: 2}
	for i := range 2 {
		if d.Enough() {
			t.Fatalf("enough after %d", i)
		}
		if got := d.Deliver(); got != agentio.Woken {
			t.Fatal(got)
		}
	}
	if !d.Enough() || out.String() != aiwire.WakeCallText+"\n"+aiwire.WakeCallText+" "+testEnds+"\n" {
		t.Errorf("%q", out.String())
	}
}

// 初回の接続が遅れたら一度だけ案内し、つながった後は通常どおりに起こす。
func TestWatchWaiting(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var out bytes.Buffer
		d := &WakingDeliverer{out: &out, endsText: testEnds, most: 2}
		d.WaitForConnection()
		time.Sleep(watchWaitingAfter - time.Nanosecond)
		synctest.Wait()
		d.mu.Lock()
		early := out.String()
		d.mu.Unlock()
		if early != "" {
			t.Fatal(early)
		}
		time.Sleep(time.Nanosecond)
		synctest.Wait()
		line := out.String()
		if !strings.HasPrefix(line, "matomezu:") || strings.Count(line, "\n") != 1 || !strings.Contains(line, WatchCommand) || !strings.Contains(line, "Command Allowlist") || d.Enough() {
			t.Fatal(line)
		}
		time.Sleep(2 * time.Minute)
		synctest.Wait()
		if out.String() != line {
			t.Fatal(out.String())
		}
		d.StopWaiting()
		if d.Deliver() != agentio.Woken || !d.Enough() || out.String() != line+aiwire.WakeCallText+" "+testEnds+"\n" {
			t.Fatal(out.String())
		}
	})
}

// 待つのをやめたときと、先に知らせを受けたときは案内しない。
func TestWatchStopsWaiting(t *testing.T) {
	for _, c := range []struct {
		event string
		do    func(*WakingDeliverer)
		want  string
	}{
		{"stopped", (*WakingDeliverer).StopWaiting, ""},
		{"notice", func(d *WakingDeliverer) { d.Deliver() }, aiwire.WakeCallText + "\n"},
	} {
		t.Run(c.event, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var out bytes.Buffer
				d := &WakingDeliverer{out: &out, endsText: testEnds, most: 2}
				d.WaitForConnection()
				time.Sleep(time.Second)
				c.do(d)
				time.Sleep(time.Minute)
				synctest.Wait()
				if out.String() != c.want {
					t.Fatalf("got %q, want %q", out.String(), c.want)
				}
			})
		})
	}
}
