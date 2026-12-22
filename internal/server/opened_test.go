package server

import (
	"strings"
	"testing"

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
