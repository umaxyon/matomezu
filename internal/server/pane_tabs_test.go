package server

import (
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

const paneSecret = "0123456789abcdef0123456789abcdef"

// openPaneTab は、会話 session の AI が matomezu を開いて、文書が鍵 secret を登録するまで
func openPaneTab(t *testing.T, p *PaneTabs, session, secret string) {
	t.Helper()
	marks := p.Start(aiwire.PaneCall{Session: session, Call: "open", Opens: 1})
	grant, ok := p.Enter(marks[0])
	if !ok || !p.Accept(grant, secret) {
		t.Fatalf("a tab opened with a mark takes no key")
	}
	p.End(session, "open")
}

func paneSeq(t *testing.T, p *PaneTabs, secret string) string {
	t.Helper()
	state, _ := p.Now(secret)
	if !state.Live {
		t.Fatal("the key is void")
	}
	return state.Input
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

	p.Start(aiwire.PaneCall{Session: "a", Call: "click"})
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
	p.Start(aiwire.PaneCall{Session: "b", Call: "js", Touches: true})
	wantRefusal(t, p, paneSecret, seq, "")
	p.Stop("b", true)
	p.Replace("b", aiProgram{Host: "2"})
	wantRefusal(t, p, paneSecret, seq, "")
}

func TestAToolThatTouchesTheWindowVoidsTheKeys(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	openPaneTab(t, p, "a", paneSecret)
	marks := p.Start(aiwire.PaneCall{Session: "a", Call: "js", Touches: true, Opens: 1})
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
	grant, _ := p.Enter(p.Start(aiwire.PaneCall{Session: "a", Call: "open", Opens: 1})[0])
	p.End("a", "open")
	p.Start(aiwire.PaneCall{Session: "a", Call: "js", Touches: true})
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
	mark := p.Start(aiwire.PaneCall{Session: "a", Call: "open", Opens: 1})[0]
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

	unused := p.Start(aiwire.PaneCall{Session: "a", Call: "failed", Opens: 1})[0]
	p.End("a", "failed")
	if _, ok := p.Enter(unused); ok {
		t.Error("an unused mark works after its tool ended")
	}

	late := p.Start(aiwire.PaneCall{Session: "a", Call: "slow", Opens: 1})[0]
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
	p.Start(aiwire.PaneCall{Session: "a", Call: "batch"})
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
	p.Replace("a", aiProgram{Host: "1"})
	openPaneTab(t, p, "a", paneSecret)
	p.Start(aiwire.PaneCall{Session: "a", Call: "batch", Seconds: 60})
	p.Stop("a", false)
	p.Replace("b", aiProgram{Host: "1"}) // 会話をクリアしても残る
	if _, ok := p.Enter(p.Start(aiwire.PaneCall{Session: "b", Call: "open", Opens: 1})[0]); ok {
		t.Error("a document takes a grant while a tool may still run")
	}
	p.End("b", "open")
	if got := p.Lingers("b"); got != time.Minute {
		t.Errorf("waits %v", got)
	}
	now = now.Add(time.Minute)
	openPaneTab(t, p, "b", strings.Repeat("e", 32))

	p.Start(aiwire.PaneCall{Session: "b", Call: "batch", Seconds: 60})
	p.Stop("b", true)
	p.End("b", "batch") // 遅れて終わりが来れば、待たない
	openPaneTab(t, p, "b", strings.Repeat("f", 32))

	// クリアしたあとに、前の会話の id で終わりが来る
	p.Start(aiwire.PaneCall{Session: "b", Call: "late", Seconds: 60})
	p.Replace("c", aiProgram{Host: "1"})
	p.End("b", "late")
	openPaneTab(t, p, "c", strings.Repeat("d", 32))
}

// 見積もりは、短すぎれば止めた時から決まった長さ、長すぎれば上限にする
func TestTheWaitForAToolLeftBehindIsBounded(t *testing.T) {
	t.Parallel()
	for seconds, want := range map[int]time.Duration{0: paneStopGrace, 1 << 40: paneRunMax} {
		p := NewPaneTabs()
		now := time.Now()
		p.now = func() time.Time { return now }
		p.Start(aiwire.PaneCall{Session: "a", Call: "tool", Seconds: seconds})
		p.Stop("a", true)
		if got := p.Lingers("a"); got != want {
			t.Errorf("%d seconds waits %v; want %v", seconds, got, want)
		}
	}
}

func TestWindowsHearWhetherAToolMayType(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	openPaneTab(t, p, "a", paneSecret)
	p.Start(aiwire.PaneCall{Session: "a", Call: "look"})
	if s, _ := p.Now(paneSecret); !s.Running || s.Types {
		t.Errorf("a tool that looks tells %+v", s)
	}
	p.Start(aiwire.PaneCall{Session: "a", Call: "type", Types: true})
	if s, _ := p.Now(paneSecret); !s.Types {
		t.Errorf("a tool that types tells %+v", s)
	}
	p.End("a", "type")
	if s, _ := p.Now(paneSecret); !s.Running || s.Types {
		t.Errorf("after the tool that types: %+v", s)
	}
}

func TestWindowsHearEachStep(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	p.Replace("a", aiProgram{Host: "1"})
	openPaneTab(t, p, "a", paneSecret)
	for _, step := range []func(){
		func() { p.Start(aiwire.PaneCall{Session: "a", Call: "click"}) },
		func() { p.End("a", "click") },
		func() { p.Replace("b", aiProgram{Host: "1"}) },
	} {
		_, changed := p.Now(paneSecret)
		step()
		select {
		case <-changed:
		default:
			t.Error("a step is not told")
		}
	}
	if p.Holds(paneSecret) {
		t.Error("the key outlives the conversation that another one replaced")
	}
}

// matomezu のコマンドが消えるか入れ替わる前には、どの会話の鍵も、まだ使っていない印と渡し状も無効にする
func TestForgettingVoidsEveryConversation(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	other := strings.Repeat("o", 32)
	openPaneTab(t, p, "a", paneSecret)
	openPaneTab(t, p, "b", other)
	_, changed := p.Now(other)
	marks := p.Start(aiwire.PaneCall{Session: "c", Call: "open", Opens: 2})
	grant, _ := p.Enter(marks[0])
	p.VoidAll()
	wantRefusal(t, p, paneSecret, "", PaneNoKey)
	wantRefusal(t, p, other, "", PaneNoKey)
	if _, ok := p.Enter(marks[1]); ok || p.Accept(grant, strings.Repeat("n", 32)) {
		t.Error("a mark or a grant from before still works")
	}
	select {
	case <-changed:
	default:
		t.Error("the windows do not hear it")
	}
}

// 動かしているツールの始まりの知らせは、終わるか、もう終わっているはずの時刻まで聞いていると答える
func TestHeardTheToolThatRunsNow(t *testing.T) {
	t.Parallel()
	p := NewPaneTabs()
	now := time.Now()
	p.now = func() time.Time { return now }
	want := func(step, session string, heard bool) {
		t.Helper()
		if got := p.Heard(session); got != heard {
			t.Errorf("%s: heard = %v", step, got)
		}
	}
	want("no notice", "a", false)
	p.Start(aiwire.PaneCall{Session: "a", Call: "1", Seconds: 60})
	want("running", "a", true)
	want("another conversation", "b", false)
	p.End("a", "1")
	want("ended", "a", false)
	p.Start(aiwire.PaneCall{Session: "a", Call: "2", Seconds: 60})
	now = now.Add(2 * time.Minute)
	want("its end was not told", "a", false)
}
