package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

func askOpenChoice(t *testing.T, url, session string) (aiwire.OpenChoice, string) {
	t.Helper()
	code, body := send(t, "POST", url+"/"+aiwire.OpenChoicePath, `{"sessionId":"`+session+`"}`, map[string]string{"Authorization": "Bearer secret"})
	var got aiwire.OpenChoice
	if code != 200 || json.Unmarshal([]byte(body), &got) != nil {
		t.Fatalf("open-choice = %d %s", code, body)
	}
	return got, body
}

// ボタンを出すかと字は、利用者の設定と言語で決まる
func TestTheOpenButtonFollowsTheUsersSettings(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	// 利用者の言語をまだ知らなければ、英語の字を渡さない（部品が覚えている字を替えてしまう）
	if got, _ := askOpenChoice(t, s.URL, "a"); !got.Show || got.Words == nil || len(got.Words) != 0 {
		t.Fatalf("before the language is known = %+v", got)
	}
	hub.mu.Lock()
	hub.lastLang = "en"
	hub.mu.Unlock()
	if got, _ := askOpenChoice(t, s.URL, "a"); !got.Show || got.Words["beside"] != "Open beside the chat" || len(got.Words) != 8 {
		t.Fatalf("by default = %+v", got)
	}
	postPerform(t, s.URL, `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:lang":"matomezu:ja","@matomezu/base:open-button":false}},"lang":"ja"}`)
	if got, _ := askOpenChoice(t, s.URL, "a"); got.Show || got.Words["beside"] != "横で開く" {
		t.Fatalf("turned off = %+v", got)
	}
	// 利用者が言語を選んでいれば、起動し直したあと窓が 1 つも来ていなくても、その言語の字を答える
	hub.mu.Lock()
	hub.lastLang = ""
	hub.mu.Unlock()
	if got, _ := askOpenChoice(t, s.URL, "a"); got.Words["beside"] != "横で開く" {
		t.Fatalf("with a chosen language, before any window = %+v", got)
	}
}

// 内蔵ブラウザの窓は、通常のブラウザの窓に数えない
func TestAPaneIsNotTheUsualBrowser(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	pane := hub.JoinPane("p")
	defer hub.Leave(pane.conn)
	if got, _ := askOpenChoice(t, s.URL, "a"); got.UsualOpen {
		t.Fatal("a pane counts as the usual browser")
	}
	here := hub.Join("h")
	if got, _ := askOpenChoice(t, s.URL, "a"); !got.UsualOpen {
		t.Fatal("a window does not count")
	}
	hub.Leave(here.conn)
	if got, _ := askOpenChoice(t, s.URL, "a"); got.UsualOpen {
		t.Fatal("a closed window still counts")
	}
}

// 中身を扱えるツールの間は忙しいと答え、答えに印も鍵も合言葉も入れない
func TestTheOpenChoiceTellsABusyPaneAndNoSecret(t *testing.T) {
	t.Parallel()
	p := newPaneTab(t, Options{}, "a")
	if got, _ := askOpenChoice(t, p.url, "a"); got.Busy {
		t.Fatal("busy between tools")
	}
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "js", Touches: true})
	if got, _ := askOpenChoice(t, p.url, "a"); !got.Busy {
		t.Fatal("not busy while a tool touches the page")
	}
	if got, _ := askOpenChoice(t, p.url, "never-seen"); got.Busy {
		t.Fatal("a conversation without a pane is busy")
	}
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Call: "js"})
	mark := p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "open2", Opens: 1})[0]
	_, body := askOpenChoice(t, p.url, "a")
	for _, secret := range []string{mark, p.key, "secret", strings.Split(p.cookie, "=")[1]} {
		if strings.Contains(body, secret) {
			t.Errorf("the answer holds %q", secret)
		}
	}
}

// 利用者がボタンで開いたタブの鍵は、次のターンを利用者が止めても残る。そのターンで AI がブラウザを使っていれば、無効になる
func TestAPaneOpenedWithTheButtonOutlivesAStoppedTurn(t *testing.T) {
	t.Parallel()
	press := func(p *paneTab, body string) {
		t.Helper()
		if code, said := send(t, "POST", p.url+"/"+aiwire.OpenChoicePath, body, map[string]string{"Authorization": "Bearer secret"}); code != 200 {
			t.Fatalf("open-choice = %d %s", code, said)
		}
	}
	tool := func(p *paneTab, call string) {
		p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: call})
		p.tell(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Call: call})
	}
	for _, c := range []struct {
		name          string
		before, among bool
		ends          bool // 押してから開き終えるまでに、ターンがふつうに終わる
		holds         bool
	}{
		{name: "only the button", holds: true},
		{name: "the AI before the button", before: true},
		{name: "the AI before the button, in a turn that ends meanwhile", before: true, ends: true, holds: true},
		{name: "the AI while the button works", among: true},
	} {
		p := newPaneTab(t, Options{}, "a")
		p.tell(aiwire.PaneCall{Step: aiwire.PaneTurnEnd})
		if c.before {
			tool(p, "look")
		}
		press(p, `{"sessionId":"a","press":true}`)
		if !p.panes.Pressed("a") {
			t.Fatal(c.name, ": not pressed")
		}
		if c.ends {
			p.tell(aiwire.PaneCall{Step: aiwire.PaneTurnEnd})
		}
		tool(p, "list")
		tool(p, "front")
		if c.among {
			tool(p, "look")
		}
		press(p, `{"sessionId":"a","done":true,"tools":2}`)
		if p.panes.Pressed("a") {
			t.Fatal(c.name, ": still pressed")
		}
		p.tell(aiwire.PaneCall{Step: aiwire.PaneInterrupt})
		if p.panes.Holds(p.key) != c.holds {
			t.Errorf("%s: holds = %v", c.name, !c.holds)
		}
	}
}

// 利用者が部品のボタンで開いている途中でも、ツールを使い終えたら、そのツールの許可の問いの印は下りる
func TestThePermissionMarkComesDownWhileTheButtonWorks(t *testing.T) {
	t.Parallel()
	url, _, _, ask, waiting := permissionWorld(t)
	ask("A")
	waiting(1)
	call(t, "POST", url+"/"+aiwire.OpenChoicePath, `{"sessionId":"S1","press":true}`, nil)
	call(t, "POST", url+"/api/ai/context-use", `{"sessionId":"S1","event":"tool-used","tool":"A"}`, nil)
	waiting(0)
}
