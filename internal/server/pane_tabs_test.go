package server

import (
	"strings"
	"testing"
	"time"
)

const paneSecret = "0123456789abcdef0123456789abcdef"

// openPaneTab は、会話 session の AI が matomezu を開いて、文書が鍵 secret を登録するまで
func openPaneTab(t *testing.T, p *PaneTabs, session, secret string) {
	t.Helper()
	marks := p.Start(session, "open", false, 1, 1)
	grant, ok := p.Enter(marks[0])
	if !ok || !p.Accept(grant, secret) {
		t.Fatalf("a tab opened with a mark takes no key")
	}
	p.End(session, "open")
}

func paneSeq(t *testing.T, p *PaneTabs, secret string) string {
	t.Helper()
	seq, _, _, ok := p.Now(secret)
	if !ok {
		t.Fatal("the key is void")
	}
	return seq
}

func wantRefusal(t *testing.T, p *PaneTabs, secret, seq string, want PaneRefusal) {
	t.Helper()
	if got := p.Check(secret, seq); got != want {
		t.Errorf("Check = %q, want %q", got, want)
	}
}

func TestATabKeyPassesOnlyInputBetweenTools(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	openPaneTab(t, p, "a", paneSecret)
	before := paneSeq(t, p, paneSecret)
	wantRefusal(t, p, paneSecret, before, "")
	wantRefusal(t, p, paneSecret, "", PaneOldInput)
	wantRefusal(t, p, strings.Repeat("x", 32), before, PaneNoKey)

	p.Start("a", "click", false, 0, 1)
	during := paneSeq(t, p, paneSecret)
	wantRefusal(t, p, paneSecret, during, PaneToolRunning)
	p.End("a", "click")
	// AI が押した物を、画面がツールの終わりのあとに送る
	wantRefusal(t, p, paneSecret, during, PaneOldInput)
	wantRefusal(t, p, paneSecret, before, PaneOldInput)
	wantRefusal(t, p, paneSecret, paneSeq(t, p, paneSecret), "")
}

func TestAnotherConversationDoesNotTouchATabKey(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	openPaneTab(t, p, "a", paneSecret)
	seq := paneSeq(t, p, paneSecret)
	p.Start("b", "js", true, 0, 1)
	wantRefusal(t, p, paneSecret, seq, "")
	p.Stop("b", true)
	p.Replace("b", "2")
	wantRefusal(t, p, paneSecret, seq, "")
}

func TestAToolThatTouchesTheWindowVoidsTheKeys(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	openPaneTab(t, p, "a", paneSecret)
	marks := p.Start("a", "js", true, 1, 1)
	wantRefusal(t, p, paneSecret, "", PaneNoKey)
	if _, ok := p.Enter(marks[0]); ok {
		t.Error("a document opened while the tool runs takes a grant")
	}
	p.End("a", "js")
	wantRefusal(t, p, paneSecret, "", PaneNoKey)
	// 開き直して、新しい鍵を登録すると、また通る
	fresh := strings.Repeat("f", 32)
	openPaneTab(t, p, "a", fresh)
	wantRefusal(t, p, fresh, paneSeq(t, p, fresh), "")
	wantRefusal(t, p, paneSecret, paneSeq(t, p, fresh), PaneNoKey)
}

func TestAGrantWaitingWhenTheWindowIsTouchedIsVoid(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	grant, _ := p.Enter(p.Start("a", "open", false, 1, 1)[0])
	p.End("a", "open")
	p.Start("a", "js", true, 0, 1)
	p.End("a", "js")
	if p.Accept(grant, paneSecret) {
		t.Error("a grant from before the tool still takes a key")
	}
}

func TestMarksAndGrantsWorkOnce(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	now := time.Now()
	p.now = func() time.Time { return now }
	mark := p.Start("a", "open", false, 1, 1)[0]
	grant, ok := p.Enter(mark)
	if !ok {
		t.Fatal("the mark is refused")
	}
	if _, again := p.Enter(mark); again {
		t.Error("the mark works twice")
	}
	if p.Accept(grant, "short") || p.Accept(grant, paneSecret) {
		t.Error("the grant works after it was tried")
	}

	unused := p.Start("a", "failed", false, 1, 1)[0]
	p.End("a", "failed")
	if _, ok := p.Enter(unused); ok {
		t.Error("an unused mark works after its tool ended")
	}

	late := p.Start("a", "slow", false, 1, 1)[0]
	now = now.Add(paneMarkTTL)
	if _, ok := p.Enter(late); ok {
		t.Error("a mark works past its time")
	}
}

func TestStoppingInTheMiddleOfAToolVoidsTheKeys(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	openPaneTab(t, p, "a", paneSecret)
	p.Stop("a", false)
	p.Stop("a", true) // 前のターンに使ったツールでは、無効にしない
	wantRefusal(t, p, paneSecret, paneSeq(t, p, paneSecret), "")
	p.Start("a", "batch", false, 0, 1)
	p.Stop("a", false)
	wantRefusal(t, p, paneSecret, "", PaneNoKey)

	// 終わりの知らせが、止めた知らせより先に来る
	p.End("a", "batch")
	fresh := strings.Repeat("f", 32)
	openPaneTab(t, p, "a", fresh)
	p.Stop("a", true)
	wantRefusal(t, p, fresh, "", PaneNoKey)
}

// 終わりの知らせが来ないままターンが終わったツールは、残りの操作をあとから行うかもしれない
func TestAToolLeftBehindKeepsNewKeysAway(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	now := time.Now()
	p.now = func() time.Time { return now }
	p.Replace("a", "1")
	openPaneTab(t, p, "a", paneSecret)
	p.Start("a", "batch", false, 0, 3)
	p.Stop("a", false)
	p.Replace("b", "1") // 会話をクリアしても残る
	if _, ok := p.Enter(p.Start("b", "open", false, 1, 1)[0]); ok {
		t.Error("a document takes a grant while a tool may still run")
	}
	p.End("b", "open")
	if got := p.Lingers("b"); got != 3*paneStepMax {
		t.Errorf("waits %v", got)
	}
	now = now.Add(3 * paneStepMax)
	openPaneTab(t, p, "b", strings.Repeat("e", 32))

	p.Start("b", "batch", false, 0, 3)
	p.Stop("b", true)
	p.End("b", "batch") // 遅れて終わりが来れば、待たない
	openPaneTab(t, p, "b", strings.Repeat("f", 32))
}

func TestWindowsHearEachStep(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	p.Replace("a", "1")
	openPaneTab(t, p, "a", paneSecret)
	for _, step := range []func(){
		func() { p.Start("a", "click", false, 0, 1) },
		func() { p.End("a", "click") },
		func() { p.Replace("b", "1") },
	} {
		_, _, changed, _ := p.Now(paneSecret)
		step()
		select {
		case <-changed:
		default:
			t.Error("a step is not told")
		}
	}
	if _, _, _, ok := p.Now(paneSecret); ok {
		t.Error("the key outlives the conversation that another one replaced")
	}
}
