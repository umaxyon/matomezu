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
	s, _ := joinWorld(t, joinStore(t))
	if got, _ := askOpenChoice(t, s.URL, "a"); !got.Show || got.Words["beside"] != "Open beside the chat" || len(got.Words) != 8 {
		t.Fatalf("by default = %+v", got)
	}
	postPerform(t, s.URL, `{"action":"@matomezu/base:settings-set","args":{"values":{"@matomezu/base:lang":"matomezu:ja","@matomezu/base:open-button":false}},"lang":"ja"}`)
	if got, _ := askOpenChoice(t, s.URL, "a"); got.Show || got.Words["beside"] != "横で開く" {
		t.Fatalf("turned off = %+v", got)
	}
}

// 通常のブラウザの窓に数えるのは、このマシンの、内蔵ブラウザの物でない窓だけ
func TestOnlyAWindowOfThisMachineIsTheUsualBrowser(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	pane, far := hub.JoinPane("p"), hub.join("f", windowFrom{lan: true})
	defer hub.Leave(pane.conn)
	defer hub.Leave(far.conn)
	if got, _ := askOpenChoice(t, s.URL, "a"); got.UsualOpen {
		t.Fatal("a pane and a window of another machine count as the usual browser")
	}
	here := hub.Join("h")
	if got, _ := askOpenChoice(t, s.URL, "a"); !got.UsualOpen {
		t.Fatal("a window of this machine does not count")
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

// 利用者がボタンで開いたあとの話しかけで始まったターンを、利用者が止めても、そのターンで AI がブラウザを使っていなければ、鍵は残る
func TestAPaneOpenedBetweenTurnsOutlivesAStoppedTurn(t *testing.T) {
	t.Parallel()
	talk := func(p *paneTab) {
		t.Helper()
		if code, body := send(t, "POST", p.url+"/"+aiwire.TalkedPath, `{"sessionId":"a"}`, map[string]string{"Authorization": "Bearer secret"}); code != 200 {
			t.Fatalf("talked = %d %s", code, body)
		}
	}
	p := newPaneTab(t, Options{}, "a")
	talk(p)
	p.tell(aiwire.PaneCall{Step: aiwire.PaneInterrupt})
	if !p.panes.Holds(p.key) {
		t.Fatal("stopping a turn that used no tool dropped the key")
	}
	// ターンで使っていれば、途中の話しかけがあっても、無効になる
	talk(p)
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "look"})
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Call: "look"})
	talk(p)
	p.tell(aiwire.PaneCall{Step: aiwire.PaneInterrupt})
	if p.panes.Holds(p.key) {
		t.Fatal("the key outlived a stopped turn that used the browser")
	}
}
