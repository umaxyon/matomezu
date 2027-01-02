package server

import (
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/process"
)

func opened(t *testing.T, srv, host string, endWithHost bool, sessions ...string) {
	t.Helper()
	end := "false"
	if endWithHost {
		end = "true"
	}
	body := `{"host":"` + host + `","sessions":["` + strings.Join(sessions, `","`) + `"],"endWithHost":` + end + `}`
	if got, _ := call(t, "POST", srv+"/api/ai/opened", body, nil); got != "{}" {
		t.Fatalf("opened = %s", got)
	}
}

func target(hub *Hub, id string) (host, session, sessionPid string) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	n := hub.participantNotes[id]
	return n.WakeHost, n.WakeSession, n.SessionPid
}

// 伝えられた会話の参加者だけが新しいプロセスに移る。同じプロセスにいたほかの会話の参加者は移らない
func TestOpenedMovesOnlyTheToldConversations(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "200", "S1", "すずめ")
	b := joinedIn(t, s.URL, "LB", "200", "S2", "つばめ")
	opened(t, s.URL, "300", true, "S1", "S9")
	if host, session, pid := target(hub, a); host != "300" || session != "S1" || pid != "300" {
		t.Fatalf("told: %q %q %q", host, session, pid)
	}
	if host, _, _ := target(hub, b); host != "200" {
		t.Fatalf("not told: %q", host)
	}
	opened(t, s.URL, "", false, "S2") // プロセス id が無ければ何もしない
	if host, _, _ := target(hub, b); host != "200" {
		t.Fatalf("no host: %q", host)
	}
}

// 同じプロセスのまま開き直した会話は、終わった印が消える
func TestOpenedClearsEnded(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	a := joinedIn(t, s.URL, "LA", "200", "S1", "すずめ")
	call(t, "GET", s.URL+"/api/ai/books", "", map[string]string{aiwire.ParticipantHeader: a, aiwire.SessionPidHeader: deadPid(t), aiwire.SessionPidSpaceHeader: process.Space()})
	if got := hub.ParticipantLive()[a].Wake; got != engine.WakeEnded {
		t.Fatalf("before: %q", got)
	}
	opened(t, s.URL, "200", false, "S1")
	if got := hub.ParticipantLive()[a].Wake; got == engine.WakeEnded {
		t.Fatalf("after: %q", got)
	}
}

// 開き直した窓の通り道は、プロセス id を持たず、開いた会話だけを名乗る。
// ツールを呼ぶ前に手でクリアしても、最初の入力で参加が伝わる。
func TestOpenedBeforeManualClear(t *testing.T) {
	t.Parallel()
	for _, session := range []string{"S1", "S2"} {
		for _, first := range []bool{false, true} {
			t.Run(session+"/openedFirst="+strconv.FormatBool(first), func(t *testing.T) {
				s, hub := joinWorld(t, joinStore(t))
				old := deadPid(t)
				id := claudeIn(t, s.URL, "LA", old, "S1", "すずめ")
				line := hub.OpenWakesWith("", "", "S1", WakeLimits{})
				if session == "S2" {
					talkedAs(t, s.URL, `{"sessionId":"S2","host":"`+old+`"}`)
				}
				hub.CloseWakes(line)
				if first {
					opened(t, s.URL, "400", true, session)
				}
				resumed := hub.OpenWakesWith("", "", session, WakeLimits{})
				opened(t, s.URL, "300", true, "other")
				if out := talkedAs(t, s.URL, `{"sessionId":"other2","host":"300"}`); out.ForAI != "" || noteOf(hub, id).SessionID != session {
					t.Fatalf("unrelated session: %+v", out)
				}
				if !first {
					before := noteOf(hub, id)
					opened(t, s.URL, "400", true, session)
					if after := noteOf(hub, id); after.wakeTarget() != before.wakeTarget() || after.WakeSession != before.WakeSession {
						t.Fatalf("changed reachable target: %+v", after)
					}
				}
				body := `{"sessionId":"S3","host":"400"}`
				out := talkedAs(t, s.URL, body)
				n := noteOf(hub, id)
				if !strings.Contains(out.ForAI, "Workroom name: すずめ") || n.SessionID != "S3" || !resumed.reaches(n) {
					t.Fatalf("first turn: %q, %+v", out.ForAI, n)
				}
				if again := talkedAs(t, s.URL, body); again.ForAI != "" {
					t.Fatalf("told twice: %+v", again)
				}
			})
		}
	}
}

// 同じ会話を別の窓でも開いたとき、元のプロセスが生きていれば、知らせの通り道の有無によらず移さない。
func TestOpenedKeepsLiveProgramOnManualClear(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	host := strconv.Itoa(os.Getpid())
	id := claudeIn(t, s.URL, "LA", host, "S1", "すずめ")
	line := hub.OpenWakesWith("", "", "S1", WakeLimits{})
	for _, session := range []string{"S1", "S3"} {
		if session == "S3" {
			talkedAs(t, s.URL, `{"sessionId":"S3","host":"`+host+`"}`)
			hub.CloseWakes(line)
			hub.OpenWakesWith("", "", session, WakeLimits{})
		}
		opened(t, s.URL, "300", true, session)
		call(t, "POST", s.URL+"/api/ai/model", `{"sessionId":"`+session+`","host":"300","model":"opus"}`, nil)
		out := talkedAs(t, s.URL, `{"sessionId":"S2","host":"300"}`)
		if n := noteOf(hub, id); out.ForAI != "" || n.SessionID != session || n.Host != host {
			t.Fatalf("taken: %+v", n)
		}
	}
}

// 元の本体が終了しても、プロセス id の付いた通り道がまだ届く間は別の窓に移さない。
func TestOpenedKeepsReachableTarget(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	old := deadPid(t)
	id := claudeIn(t, s.URL, "LA", old, "S1", "すずめ")
	line := hub.OpenWakesWith(old, "", "S1", WakeLimits{})
	opened(t, s.URL, "400", true, "S1")
	if n := noteOf(hub, id); !line.reaches(n) || n.Host != old || n.WakeHost != old {
		t.Fatalf("lost original line: %+v", n)
	}
}

// 参加中の会話を二つ持つプログラムを開き直す。閉じていた間の文と、開き直したあとに送った文がそれぞれの会話に届く
func TestOpenedTwoConversations(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	from := joinedIn(t, s.URL, "LA", "100", "SA", "ひよこ")
	joinedIn(t, s.URL, "LB", "200", "SB", "すずめ")
	joinedIn(t, s.URL, "LC", "200", "SC", "つばめ")
	noticeOf(t, s.URL, from)
	old := hub.OpenWakesWith("200", "", "", WakeLimits{})
	wakes(hub, old)
	hub.CloseWakes(old)
	sendMessage(t, s.URL, from, "すずめ", "木の実")
	line := hub.OpenWakesWith("300", "", "", WakeLimits{})
	defer hub.CloseWakes(line)
	opened(t, s.URL, "300", false, "SB", "SC", "unjoined")
	sendMessage(t, s.URL, from, "つばめ", "青い空")
	want := map[string]string{"SB": "木の実", "SC": "青い空"}
	for {
		it, ok := hub.nextWake(line, time.Now())
		if !ok {
			break
		}
		if word := want[it.Session]; word == "" || !strings.Contains(it.Text, word) {
			t.Fatalf("unexpected wake: %+v", it)
		}
		delete(want, it.Session)
		hub.AckWake(line.id, it.ID, aiwire.WakeDelivered, time.Now())
	}
	if len(want) != 0 {
		t.Fatalf("missing wakes: %v", want)
	}
}
