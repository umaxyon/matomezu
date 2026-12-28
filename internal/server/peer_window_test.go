package server

// 窓が無い間に、ほかのホストから届く封筒を断る（peer_message.go の receiveEnvelope・window.go の noWindow）

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 窓が 0 になってから windowGrace 過ぎるまでは窓があるとみなし、窓がつながっている間はいつも窓がある（起動した時刻も 0 になった時刻と同じに数える）
func TestNoWindowAfterTheGrace(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	gone := h.windowsGoneAt
	for _, c := range []struct {
		name  string
		after time.Duration
		want  bool
	}{
		{"just after the start", 0, false},
		{"just before the grace ends", windowGrace - time.Second, false},
		{"when the grace ends", windowGrace, true},
	} {
		if got := h.noWindow(gone.Add(c.after)); got != c.want {
			t.Errorf("%s: noWindow = %v, want %v", c.name, got, c.want)
		}
	}
	w := h.Join("")
	if h.noWindow(time.Now().Add(time.Hour)) {
		t.Error("noWindow is true while a window is joined")
	}
	h.Leave(w.conn)
	if h.windowsGoneAt.Before(gone) || h.windowsGoneAt.Equal(gone) {
		t.Error("the time the last window left is not kept")
	}
	if !h.noWindow(time.Now().Add(windowGrace)) {
		t.Error("noWindow is false after the grace since the last window left")
	}
}

// 窓が無い間は、レシーバー宛て・リプライ・ワークルーム宛てを no-window で断り、キャンセルの知らせは受ける。断ったリプライは、リプライを待つ覚えを残す
func TestNoWindowRefusesEnvelopes(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.keepReplyHeld("r1", replyWait{to: engine.ReceiverDestination{Receiver: "ex16:tally-reply"}, peer: a.selfHostID()})
	b.mu.Unlock()
	from := WorkroomAddress{Host: a.selfHostID(), Workroom: "la"}
	to := WorkroomAddress{Host: b.selfHostID()}
	toRoom := WorkroomAddress{Host: b.selfHostID(), Workroom: "s2"}
	for _, c := range []struct {
		name    string
		env     Envelope
		refused bool
	}{
		{"a payload to a receiver", Envelope{ID: "e1", From: WorkroomAddress{Host: a.selfHostID()}, To: to, Sender: "user", Plugin: "ex16", Receiver: &engine.ReceiverDestination{Receiver: "ex16:tally-add"}, Args: json.RawMessage("{}")}, true},
		{"a reply", Envelope{ID: "e2", From: from, To: to, Sender: "ai", InReplyTo: "r1", Args: json.RawMessage("{}")}, true},
		{"a message to a workroom", Envelope{ID: "e3", From: from, To: toRoom, Sender: "ai", Text: "やあ"}, true},
		{"a cancel notice", Envelope{ID: "e4", From: from, To: toRoom, Sender: "ai", Text: "やあ", Cancel: "e0"}, false},
		{"a cancel notice of a message that ended waiting for approval", Envelope{ID: "e5", From: from, To: to, Sender: "ai", Text: "やあ", Cancel: "e0", Undelivered: true}, false},
	} {
		got := b.receiveEnvelope(c.env)
		if (got.Reason == reasonNoWindow) != c.refused {
			t.Errorf("%s: answered %+v, refused with no-window = %v", c.name, got, c.refused)
		}
	}
	b.mu.Lock()
	_, kept := b.replies.get("r1")
	b.mu.Unlock()
	if !kept {
		t.Error("the reply refused with no-window forgot the wait for the reply")
	}
	if got := undeliveredReason("no-window"); got != reasonNoWindow {
		t.Errorf("undeliveredReason(no-window) = %q", got)
	}
}

// 窓が無いので封筒を断るとき、常駐の画面の URL（Options.URL）を添える
func TestNoWindowTellsTheScreenURL(t *testing.T) {
	t.Parallel()
	_, hub := newServerOn(t, Options{URL: "http://127.0.0.1:5399/"}, joinStore(t))
	u := hub.screenURL.Load()
	if u == nil || *u != "http://127.0.0.1:5399/" {
		t.Fatalf("screen URL = %v", u)
	}
	if got := noWindowDetail(*u); !strings.Contains(got, "(its screen is at http://127.0.0.1:5399/ on that machine)") {
		t.Fatalf("detail = %q", got)
	}
}
