package server

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// joinedWith は、セッション session を join で運ぶ参加者を作り、ワークルーム room（id）に受け入れる（occupant がいれば外して入れる）。参加者の id を返す
func joinedWith(t *testing.T, srv, link, session, room, occupant string) string {
	t.Helper()
	got, _ := call(t, "POST", srv+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"`+link+`","sessionId":"`+session+`"}`, nil)
	var joined Joined
	if json.Unmarshal([]byte(got), &joined) != nil || !joined.OK {
		t.Fatalf("join = %s", got)
	}
	args := `{"workroom":"` + room + `"}`
	if occupant != "" {
		args = `{"workroom":"` + room + `","occupant":"` + occupant + `"}`
	}
	if _, out := postPerform(t, srv, `{"action":"@matomezu/base:participant-accept","args":`+args+`,"on":{"record":"`+joined.Participant+`"},"lang":"ja","now":"2026-11-08T01:00:00.000Z"}`); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("accept = %s", out)
	}
	return joined.Participant
}

// newRoom は、ワークルーム name を作り、その id を返す
func newRoom(t *testing.T, srv, name string) string {
	t.Helper()
	_, made := postPerform(t, srv, `{"action":"@matomezu/base:workroom-add","args":{"name":"`+name+`","bird":"@matomezu/base:bird-kind-inko"},"lang":"ja","now":"2026-11-08T00:59:00.000Z"}`)
	var out struct{ Result struct{ Workroom string } }
	if json.Unmarshal([]byte(made), &out) != nil || out.Result.Workroom == "" {
		t.Fatalf("workroom-add = %s", made)
	}
	return out.Result.Workroom
}

// sessionNotice は、参加の id を持たずにセッション id session を運ぶ呼び出し（MCP が起動し直した会話）の返事の知らせ
func sessionNotice(t *testing.T, srv, session string) string {
	t.Helper()
	_, h := call(t, "GET", srv+"/api/ai/books", "", map[string]string{aiwire.HostSessionHeader: session})
	text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
	return text
}

// 受け入れで別の会話に替えられた会話には、常駐を起動し直したあとでも、次のターンの始まりのフックで 1 度だけ「別の会話が入った」と伝わり、
// 外れたと分かるセッション名（作業名ではない）も 1 度だけ渡る。同じセッションの呼び出しの返事では重ねて伝えない
func TestTakenOverSessionIsToldOnceAtItsNextTurn(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, _ := joinWorld(t, store)
	room := newRoom(t, s.URL, "ひよこ")
	first := joinedWith(t, s.URL, "L1", "SA", room, "")
	joinedWith(t, s.URL, "L2", "SB", room, first)

	s2, _ := joinWorld(t, store) // 常駐を起動し直す（置き場所から読み直す）
	out := talkedAs(t, s2.URL, `{"sessionId":"SA","host":"100"}`)
	if !strings.Contains(out.ForAI, "another conversation into your workroom ひよこ") || out.LeftTitle != "ひよこ (left)" || out.WorkTitle != "" {
		t.Fatalf("talked = %+v", out)
	}
	if again := talkedAs(t, s2.URL, `{"sessionId":"SA","host":"100"}`); again.ForAI != "" || again.LeftTitle != "" {
		t.Fatalf("told twice: %+v", again)
	}
	if text := sessionNotice(t, s2.URL, "SA"); text != "" {
		t.Fatalf("told again on a call: %q", text)
	}
}

// 呼び出しの返事が先に伝えても、外れたと分かるセッション名は次のターンの始まりのフックで渡る（伝える文は重ねない）
func TestTakenOverSessionToldOnACallStillGetsItsTitle(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	room := newRoom(t, s.URL, "ひよこ")
	first := joinedWith(t, s.URL, "L1", "SA", room, "")
	joinedWith(t, s.URL, "L2", "SB", room, first)

	if text := sessionNotice(t, s.URL, "SA"); !strings.Contains(text, "another conversation") {
		t.Fatalf("notice = %q", text)
	}
	if text := sessionNotice(t, s.URL, "SA"); text != "" {
		t.Fatalf("told twice: %q", text)
	}
	out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`)
	if out.ForAI != "" || out.LeftTitle != "ひよこ (left)" {
		t.Fatalf("talked = %+v", out)
	}
}

// 自分のセッションで同じワークルームに入り直した会話（前の自分を外して入った）には、何も残さない
func TestRejoinInTheSameSessionLeavesNoDeparture(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	room := newRoom(t, s.URL, "ひよこ")
	first := joinedWith(t, s.URL, "L1", "SA", room, "")
	joinedWith(t, s.URL, "L2", "SA", room, first)

	hub.mu.Lock()
	left := len(hub.departures)
	hub.mu.Unlock()
	if left != 0 {
		t.Fatalf("departures = %+v", hub.departures)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); strings.Contains(out.ForAI, "no longer") || out.LeftTitle != "" {
		t.Fatalf("talked = %+v", out)
	}
}

// 外れた訳はデータから決まる: 常駐がセッションが終わったと見て外した受け入れ済みの参加者は ended、要求中の参加者は残さない、キャンセルは cancelled
func TestDepartureReasons(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	room := newRoom(t, s.URL, "ひよこ")
	ended := joinedWith(t, s.URL, "L1", "SA", room, "")
	if err := hub.leaveEnded(ended); err != nil {
		t.Fatal(err)
	}
	asked := func(link, session string) string {
		got, _ := call(t, "POST", s.URL+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"`+link+`","sessionId":"`+session+`"}`, nil)
		var joined Joined
		_ = json.Unmarshal([]byte(got), &joined)
		return joined.Participant
	}
	quiet := asked("L2", "SB")
	if err := hub.leaveEnded(quiet); err != nil {
		t.Fatal(err)
	}
	cancelled := asked("L3", "SC")
	if _, out := postPerform(t, s.URL, `{"action":"@matomezu/base:participant-cancel","args":{},"on":{"record":"`+cancelled+`"},"lang":"ja","now":"2026-11-08T01:00:00.000Z"}`); !strings.Contains(out, `"ok":true`) {
		t.Fatalf("cancel = %s", out)
	}

	hub.mu.Lock()
	got := map[string]string{}
	for _, d := range hub.departures {
		got[d.Participant] = d.Why
	}
	hub.mu.Unlock()
	if len(got) != 2 || got[ended] != departEnded || got[cancelled] != departCancelled {
		t.Fatalf("departures = %v", got)
	}
}

// conversationNotice は、会話 session が運んだ呼び出し（1 つのプロセスがいくつもの会話を持つ AI のプログラム。参加の id は participant、無ければ空）の結果に載る知らせ
func conversationNotice(t *testing.T, srv, session, participant string) string {
	t.Helper()
	headers := map[string]string{aiwire.HostHeader: "100", aiwire.CallSessionHeader: session}
	if participant != "" {
		headers[aiwire.ParticipantHeader] = participant
	}
	_, h := call(t, "GET", srv+"/api/ai/books", "", headers)
	text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
	return text
}

// 呼び出しごとに会話を名乗る AI のプログラムの MCP が起動し直して参加の id を失っても、外れた会話の呼び出しの結果で 1 度だけ伝わる。
// 同じプログラムのほかの会話の呼び出しには伝えず、1 度きりの知らせも使わない
func TestDepartedConversationIsToldOnceOnItsCall(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	conversationNotice(t, s.URL, "SA", "")
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	if text := conversationNotice(t, s.URL, "SX", ""); text != "" {
		t.Fatalf("another conversation was told: %q", text)
	}
	if text := conversationNotice(t, s.URL, "SA", ""); !strings.Contains(text, "the user removed you") {
		t.Fatalf("the departed conversation was not told: %q", text)
	}
	if text := conversationNotice(t, s.URL, "SA", ""); text != "" {
		t.Fatalf("told twice: %q", text)
	}
}

// 参加者が新しい会話に移ったあと（opencode の /new）に外れたら、伝えるのは新しい会話だけ: 開いたままの前の会話の呼び出しにも
// （MCP がまだ参加の id を覚えていても）、ターンの始まりのフックにも伝えず、1 度きりの知らせを使わない
func TestTheConversationLeftBehindIsNotToldOfTheDeparture(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "S1", "ひよこ")
	conversationNotice(t, s.URL, "S1", "")
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"100","replaces":"S1"}`)
	if n := noteOf(hub, id); n.SessionID != "S2" {
		t.Fatalf("the participant after /new: %+v", n)
	}
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	if text := conversationNotice(t, s.URL, "S1", id); text != "" {
		t.Errorf("the call of the conversation left behind, before another join, with the participant id, was told: %q", text)
	}
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ") // 別の会話の join で、外れた参加者の、常駐だけが持つ記録が消える
	if text := conversationNotice(t, s.URL, "S1", id); text != "" {
		t.Errorf("the call of the conversation left behind, after another join, was told: %q", text)
	}
	if text := conversationNotice(t, s.URL, "S1", ""); text != "" {
		t.Errorf("the call of the conversation left behind was told: %q", text)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"S1","host":"100"}`); out.ForAI != "" || out.LeftTitle != "" {
		t.Errorf("the turn of the conversation left behind was told: %+v", out)
	}
	if text := conversationNotice(t, s.URL, "S2", ""); !strings.Contains(text, "the user removed you") {
		t.Errorf("the departed conversation was not told: %q", text)
	}
}

// 前の会話がまた参加してから外れても、移った先の会話あての、まだ伝えていない記録は残る
func TestRejoinOfTheConversationLeftBehindKeepsTheDepartureOfTheOther(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "S1", "ひよこ")
	conversationNotice(t, s.URL, "S1", "")
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"100","replaces":"S1"}`)
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	again := joinedIn(t, s.URL, "LB", "100", "S1", "すずめ")
	talkedAs(t, s.URL, `{"sessionId":"S1","host":"100"}`)
	conversationNotice(t, s.URL, "S1", again)
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, again)
	for _, session := range []string{"S1", "S2"} {
		if text := conversationNotice(t, s.URL, session, ""); !strings.Contains(text, "the user removed you") {
			t.Errorf("%s was not told: %q", session, text)
		}
	}
}

// 会話を 1 つずつ持つと名乗らない AI のプログラムで、参加者が前の会話に結ばれたまま、新しい会話の呼び出しがプロセス id で参加者になっていたら、
// 外れたことはその新しい会話のターンの始まりにも伝わる
func TestTheConversationHeldByItsProgramIsToldOfTheDeparture(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "S1", "ひよこ")
	for _, session := range []string{"S1", "S2"} {
		call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: session})
	}
	if n := noteOf(hub, id); n.SessionID != "S1" || n.WakeSession != "S2" {
		t.Fatalf("the participant held by its program: %+v", n)
	}
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	if out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"100"}`); !strings.Contains(out.ForAI, "the user removed you") {
		t.Fatalf("talked = %+v", out)
	}
}

// サブエージェントが親の会話より先に呼んでも、サブエージェントごとに 1 度だけ伝え、親の会話にもあとで 1 度だけ伝わる。
// MCP が参加の id を覚えていても、起動し直して失っていても同じ
func TestASubagentToldOfTheDepartureLeavesItToItsConversation(t *testing.T) {
	t.Parallel()
	for name, remembered := range map[string]bool{"the MCP remembers the participant": true, "the MCP restarted": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, _ := joinWorld(t, joinStore(t))
			id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
			windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
			for _, c := range []struct {
				subagent string
				told     bool
			}{{"C1", true}, {"C1", false}, {"C2", true}, {"", true}, {"", false}, {"C3", false}} {
				headers := map[string]string{aiwire.HostHeader: "100", aiwire.CallSessionHeader: "SA"}
				if remembered {
					headers[aiwire.ParticipantHeader] = id
				}
				if c.subagent != "" {
					headers[aiwire.CallSubagentHeader] = c.subagent
				}
				_, h := call(t, "GET", s.URL+"/api/ai/books", "", headers)
				text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader))
				if strings.Contains(text, "the user removed you") != c.told {
					t.Fatalf("subagent %q: told %q, want %v", c.subagent, text, c.told)
				}
			}
		})
	}
}

// サブエージェントに伝えたあと、親の会話が matomezu を呼ばずに次のターンを始めたら、ターンの始まりのフックが親に 1 度だけ伝える
func TestTheTurnAfterASubagentWasToldTellsTheConversation(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	_, h := call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "100", aiwire.CallSessionHeader: "SA", aiwire.CallSubagentHeader: "C1"})
	if text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader)); !strings.Contains(text, "the user removed you") {
		t.Fatalf("the subagent was not told: %q", text)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); !strings.Contains(out.ForAI, "the user removed you") {
		t.Fatalf("the turn after the subagent was not told: %+v", out)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); out.ForAI != "" {
		t.Fatalf("told twice: %+v", out)
	}
}

// 同じプロセスの会話のクリア（端末の /clear）で移ったあとに外れたときも、クリアの前の会話を開き直したターンには伝えず、移った先の会話に伝える
func TestTheConversationReopenedAfterAClearIsNotToldOfTheDeparture(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "S1", "ひよこ")
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: "S1", aiwire.SessionPidHeader: "100"})
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"100"}`)
	if n := noteOf(hub, id); n.SessionID != "S2" || n.WakeSession != "S1" {
		t.Fatalf("the participant after /clear: %+v", n)
	}
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	if out := talkedAs(t, s.URL, `{"sessionId":"S1","host":"200"}`); out.ForAI != "" || out.LeftTitle != "" {
		t.Errorf("the reopened conversation was told: %+v", out)
	}
	if text := sessionNotice(t, s.URL, "S1"); text != "" {
		t.Errorf("the call of the reopened conversation was told: %q", text)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"100"}`); !strings.Contains(out.ForAI, "the user removed you") || out.LeftTitle != "ひよこ (left)" {
		t.Errorf("the conversation it moved to was not told: %+v", out)
	}
}

// 移った先の会話への結果に載せた文が渡っていなくても、クリアの前の会話には伝えず、控えも見せない
func TestAnUnheardDepartureIsNotToldToTheConversationLeftBehind(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "S1", "ひよこ")
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: "S1", aiwire.SessionPidHeader: "100"})
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"100"}`)
	checksRepliesOf(t, s.URL, "100", "S2")
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	told := sessionNotice(t, s.URL, "S2")
	got := repliedOf(t, s.URL, "S2")
	if len(got.Notices) != 1 || got.Notices[0].Text != told {
		t.Fatalf("replied = %+v, want %q", got, told)
	}
	leftAlone := func(when string) {
		t.Helper()
		if left := repliedOf(t, s.URL, "S1"); len(left.Notices) != 0 {
			t.Fatalf("%s: the conversation left behind is asked: %+v", when, left)
		}
		if out := talkedAs(t, s.URL, `{"sessionId":"S1","host":"200"}`); out.ForAI != "" {
			t.Fatalf("%s: the conversation left behind was told: %+v", when, out)
		}
		if n := sessionNotice(t, s.URL, "S1"); n != "" {
			t.Fatalf("%s: the call of the conversation left behind was told: %q", when, n)
		}
	}
	leftAlone("before the answer")
	answerReplies(t, s.URL, "S2", nil, []string{got.Notices[0].ID})
	leftAlone("after the answer")
	if out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"100"}`); out.ForAI != told {
		t.Fatalf("the conversation it moved to was not told again: %+v", out)
	}
}

// 会話のクリアで移ったあと、フックより先に、また新しい会話の呼び出しがプロセス id で参加者になっていても、外れたことはその会話のターンの始まりに伝わる
func TestTheConversationHeldByItsProgramAfterAClearIsToldOfTheDeparture(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "S1", "ひよこ")
	held := func(session string) {
		call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "100", aiwire.HostSessionHeader: session, aiwire.SessionPidHeader: "100"})
	}
	held("S1")
	talkedAs(t, s.URL, `{"sessionId":"S2","host":"100"}`)
	held("S3")
	if n := noteOf(hub, id); n.SessionID != "S2" || n.WakeSession != "S3" {
		t.Fatalf("the participant held by its program: %+v", n)
	}
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	if out := talkedAs(t, s.URL, `{"sessionId":"S3","host":"100"}`); !strings.Contains(out.ForAI, "the user removed you") {
		t.Fatalf("talked = %+v", out)
	}
}

// 結果に載せた知らせを確かめると名乗った会話には、外れた事の知らせも、会話に渡ったと確かめるまで渡し直す。答えが来るまでは、次の結果にもターンの始まりにも載せない
func TestUnheardDepartureOnAReplyIsToldAgain(t *testing.T) {
	t.Parallel()
	for name, remembered := range map[string]bool{"the MCP remembers the participant": true, "the MCP restarted": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s, _ := joinWorld(t, joinStore(t))
			id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
			noticeOf(t, s.URL, id)
			checksRepliesOf(t, s.URL, "100", "SA")
			windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
			reply := func() string {
				if remembered {
					return noticeOf(t, s.URL, id)
				}
				return sessionNotice(t, s.URL, "SA")
			}
			for i, heard := range []bool{false, true} {
				told := reply()
				if !strings.Contains(told, "the user removed you") {
					t.Fatalf("round %d: notice = %q", i, told)
				}
				if n := reply(); n != "" {
					t.Fatalf("round %d: told again before the answer: %q", i, n)
				}
				if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); out.ForAI != "" {
					t.Fatalf("round %d: a turn told it before the answer: %+v", i, out)
				}
				got := repliedOf(t, s.URL, "SA")
				if len(got.Notices) != 1 || got.Notices[0].Text != told {
					t.Fatalf("round %d: replied = %+v", i, got)
				}
				if heard {
					answerReplies(t, s.URL, "SA", []string{got.Notices[0].ID}, nil)
				} else {
					answerReplies(t, s.URL, "SA", nil, []string{got.Notices[0].ID})
				}
			}
			if n := reply(); n != "" {
				t.Fatalf("told after it was heard: %q", n)
			}
			if got := repliedOf(t, s.URL, "SA"); len(got.Notices) != 0 {
				t.Fatalf("kept after the answer: %+v", got)
			}
		})
	}
}

// サブエージェントに伝えたあと、親への結果が会話に渡らなければ、次のターンの始まりが親に 1 度だけ伝える
func TestTheTurnAfterAnUnheardDepartureTellsTheConversationOnce(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, id)
	checksRepliesOf(t, s.URL, "100", "SA")
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	_, h := call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.HostHeader: "100", aiwire.CallSessionHeader: "SA", aiwire.CallSubagentHeader: "C1"})
	if text, _ := url.QueryUnescape(h.Get(aiwire.NoticeHeader)); !strings.Contains(text, "the user removed you") {
		t.Fatalf("the subagent was not told: %q", text)
	}
	if got := repliedOf(t, s.URL, "SA"); len(got.Notices) != 0 {
		t.Fatalf("the reply to the subagent waits for an answer: %+v", got)
	}
	if n := noticeOf(t, s.URL, id); !strings.Contains(n, "the user removed you") {
		t.Fatalf("the conversation was not told: %q", n)
	}
	answerReplies(t, s.URL, "SA", nil, []string{repliedOf(t, s.URL, "SA").Notices[0].ID})
	if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); !strings.Contains(out.ForAI, "the user removed you") {
		t.Fatalf("the turn after was not told: %+v", out)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); out.ForAI != "" {
		t.Fatalf("told twice: %+v", out)
	}
	if got := repliedOf(t, s.URL, "SA"); len(got.Notices) != 0 || len(hub.departures) != 0 {
		t.Fatalf("kept after the turn told it: %+v, %+v", got, hub.departures)
	}
}

// 外れたあとにフックが確かめると名乗っても、結果に載せた文の控えを持ち、常駐を起動し直しても残る
func TestTheHeldDepartureOutlivesTheResident(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	s, _ := joinWorld(t, store)
	id := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	noticeOf(t, s.URL, id)
	windowPerform(t, s.URL, "@matomezu/base:participant-remove", `{}`, id)
	checksRepliesOf(t, s.URL, "100", "SA")
	told := noticeOf(t, s.URL, id)
	s, _ = joinWorld(t, store)
	got := repliedOf(t, s.URL, "SA")
	if len(got.Notices) != 1 || got.Notices[0].Text != told {
		t.Fatalf("replied = %+v, want %q", got, told)
	}
	answerReplies(t, s.URL, "SA", nil, []string{got.Notices[0].ID})
	if n := sessionNotice(t, s.URL, "SA"); n != told {
		t.Fatalf("again = %q", n)
	}
}

// 参加の要求を断られた会話には、結果に載せた文が渡っていなければ、もう一度だけ起こす。答えを待つ間は起こさない
func TestUnheardDeclineOnAReplyWakesAgain(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	got, _ := call(t, "POST", s.URL+"/api/ai/join", `{"ai":"codex","model":"gpt","env":"wsl-linux","link":"LA","sessionId":"SA","host":"100"}`, map[string]string{aiwire.HostHeader: "100"})
	var joined Joined
	if json.Unmarshal([]byte(got), &joined) != nil || !joined.OK {
		t.Fatalf("join = %s", got)
	}
	checksRepliesOf(t, s.URL, "100", "SA")
	windowPerform(t, s.URL, "@matomezu/base:participant-decline", `{}`, joined.Participant)
	if n := noticeOf(t, s.URL, joined.Participant); n != declinedText {
		t.Fatalf("notice = %q", n)
	}
	line := hub.OpenWakesWith("100", "", "", WakeLimits{})
	if w := wakes(hub, line); len(w) != 0 {
		t.Fatalf("woken before the answer: %q", w)
	}
	answerReplies(t, s.URL, "SA", nil, []string{repliedOf(t, s.URL, "SA").Notices[0].ID})
	if w := wakes(hub, line); len(w) != 1 || !strings.Contains(w[0], "join declined") {
		t.Fatalf("wakes = %q", w)
	}
	if out := talkedAs(t, s.URL, `{"sessionId":"SA","host":"100"}`); out.ForAI != declinedText {
		t.Fatalf("the turn was not told: %+v", out)
	}
	if w := wakes(hub, line); len(w) != 0 {
		t.Fatalf("woken after it was told: %q", w)
	}
}
