package server

import (
	"encoding/json"
	"strings"
	"testing"
)

// 起きた事の再現: 送り先の参加者が受け取る前に、利用者が「続ける」で同じワークルームに別の参加者を入れると、待っていた AI 間メッセージはその参加者へ移る。
// 送り手には何も知らせない。前の参加者だけに向けた物（参加の答え）は移らない
func TestContinuingMovesTheWaitingMessagesToTheNewParticipant(t *testing.T) {
	t.Parallel()
	s, _ := joinWorld(t, joinStore(t))
	room := newRoom(t, s.URL, "ひよこ")
	old := joinedWith(t, s.URL, "L1", "S1", room, "")
	sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
	noticeOf(t, s.URL, sender) // 参加の答えを先に受けておく
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "一つ目"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "二つ目"); !sent.OK {
		t.Fatalf("sent = %+v", sent)
	}
	next := joinedWith(t, s.URL, "L2", "S2", room, old)
	got := noticeOf(t, s.URL, next)
	first, second := strings.Index(got, "一つ目"), strings.Index(got, "二つ目")
	if first < 0 || second < first {
		t.Fatalf("the new participant got %q", got)
	}
	if got := noticeOf(t, s.URL, sender); strings.Contains(got, "dropped") {
		t.Fatalf("the sender was told %q", got)
	}
}

// 移さない外れ方（利用者が外した・前のワークルームを消して新しく始めた・行列の上限で押し出した）では捨て、送り手の AI に、どの 1 通かと訳を知らせる
func TestDroppingAWaitingMessageTellsItsSender(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		do   func(t *testing.T, srv string, hub *Hub, room, old string)
		why  string
	}{
		{"the user removed the participant", func(t *testing.T, _ string, hub *Hub, _, old string) {
			userDoes(t, hub, "@matomezu/base:participant-remove", old)
		}, "left the workroom"},
		{"the user started anew in place of the workroom", func(t *testing.T, srv string, _ *Hub, room, old string) {
			got, _ := call(t, "POST", srv+"/api/ai/join", `{"ai":"claude","model":"opus","env":"wsl-linux","link":"L2","sessionId":"S2"}`, nil)
			var joined Joined
			if json.Unmarshal([]byte(got), &joined) != nil || !joined.OK {
				t.Fatalf("join = %s", got)
			}
			id := joined.Participant
			if _, out := postPerform(t, srv, `{"action":"@matomezu/base:participant-accept","args":{"newWorkroom":{"name":"ひよこ","bird":"inko"},"discarding":{"workroom":"`+room+`","occupant":"`+old+`"}},"on":{"record":"`+id+`"},"lang":"ja","now":"2026-11-08T01:00:00.000Z"}`); !strings.Contains(out, `"ok":true`) {
				t.Fatalf("accept = %s", out)
			}
		}, "left the workroom"},
		{"other notices pushed it out of the queue", func(t *testing.T, _ string, hub *Hub, _, old string) {
			hub.mu.Lock()
			defer hub.mu.Unlock()
			for range wakeQueueMax {
				hub.enqueueWake(wakeItem{participant: old, kind: wakeHost, line: "matomezu: host"})
			}
		}, "too many notices"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			s, hub := joinWorld(t, joinStore(t))
			room := newRoom(t, s.URL, "ひよこ")
			old := joinedWith(t, s.URL, "L1", "S1", room, "")
			sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
			noticeOf(t, s.URL, sender)
			if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "待っている 1 通"); !sent.OK {
				t.Fatalf("sent = %+v", sent)
			}
			c.do(t, s.URL, hub, room, old)
			got := noticeOf(t, s.URL, sender)
			if !strings.Contains(got, `your message to AI "ひよこ" was dropped`) || !strings.Contains(got, c.why) || !strings.Contains(got, "待っている 1 通") {
				t.Fatalf("the sender was told %q", got)
			}
		})
	}
}

// ほかのホストの AI が送った 1 通を捨てたら、送り手のホストへ運び、そのホストが送り手のワークルームの AI に、こちらのホストエイリアスつきで知らせる
func TestDroppingAMessageFromAnotherHostTellsThatHost(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, bs, a, b := pairedWorlds(t)
	lb := aliasIn(t, a)
	s1 := joinedIn(t, as.URL, "LA", "100", "SA", "s1")
	noticeOf(t, as.URL, s1)
	s2 := joinedIn(t, bs.URL, "LB", "200", "SB", "s2")
	if sent := sendTo(t, as.URL, s1, lb, "s2", "向こうへ"); !sent.OK || sent.Alive != roomAlive && sent.Alive != roomLapsed {
		t.Fatalf("sent = %+v", sent)
	}
	waitFor(t, "B queued it", func() bool {
		b.mu.Lock()
		defer b.mu.Unlock()
		return len(b.wakeQueue[s2]) > 0
	})
	userDoes(t, b, "@matomezu/base:participant-remove", s2)
	var got string
	waitFor(t, "A told s1", func() bool {
		got = noticeOf(t, as.URL, s1)
		return got != ""
	})
	if !strings.Contains(got, `your message to AI "s2" on host "`+lb+`" was dropped`) || !strings.Contains(got, "向こうへ") {
		t.Fatalf("s1 was told %q", got)
	}
}

// send_message の答えは、受けたときに送り先の AI が生きていたかを添える（list_workrooms の alive と同じ）。ほかのホストへ送った物は、そのホストが答える
func TestTheAnswerSaysWhetherTheRecipientIsAlive(t *testing.T) {
	t.Parallel()
	s, hub := joinWorld(t, joinStore(t))
	to := joinedIn(t, s.URL, "LT", "200", "ST", "ひよこ")
	sender := joinedIn(t, s.URL, "LS", "300", "SS", "すずめ")
	hub.mu.Lock()
	n := hub.participantNotes[to]
	n.Called = ""
	hub.participantNotes[to] = n
	hub.mu.Unlock()
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "眠っている?"); !sent.OK || sent.Alive != roomLapsed {
		t.Fatalf("lapsed: %+v", sent)
	}
	line := hub.OpenWakesWith("200", "", "ST", WakeLimits{})
	defer hub.CloseWakes(line)
	if sent, _ := sendMessage(t, s.URL, sender, "ひよこ", "起きている?"); !sent.OK || sent.Alive != roomAlive {
		t.Fatalf("alive: %+v", sent)
	}
}
