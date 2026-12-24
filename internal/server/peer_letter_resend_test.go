package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

// loseMessageAnswers は、h が from からの封筒を受けたあと、lost が真の間は答えを返さずに接続を切るようにする
// （h が from へ張ったリバース接続は、替える前の口で答えるので、張るのをやめさせる）
func loseMessageAnswers(t *testing.T, h, from *Hub, lost *atomic.Bool) {
	t.Helper()
	e := h.entrance.Load()
	inner := e.srv.Handler
	losing := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == peer.MessagePath && lost.Load() {
			inner.ServeHTTP(httptest.NewRecorder(), r)
			panic(http.ErrAbortHandler)
		}
		inner.ServeHTTP(w, r)
	})
	e.srv.Handler = losing
	// やめた物を reverseOut に残すので、張り直さない
	ps := e.peers
	ps.mu.Lock()
	if d := ps.reverseOut[from.selfHostID()]; d != nil {
		d.cancel()
	}
	ps.mu.Unlock()
	fs := from.entrance.Load().peers
	waitFor(t, "the reverse connection is gone", func() bool {
		fs.mu.Lock()
		defer fs.mu.Unlock()
		return fs.reverseIn[h.selfHostID()] == nil
	})
}

// sendDraftAgain は、a の窓の利用者が、下書きに戻ったレター id を同じ中身のまま送り直し、運び終わるまで待つ
func sendDraftAgain(t *testing.T, a *Hub, to, id, title string) {
	t.Helper()
	args, _ := json.Marshal(map[string]any{"addressee": to, "title": title, "body": "本文"})
	p := performOne(outboxLetterSend, args, &engine.On{Record: id})
	p.Client = "window-1"
	if out, err := a.Perform(p); err != nil || !out.OK {
		t.Fatalf("send again = %+v, %v", out, err)
	}
	waitFor(t, "the letter is carried", func() bool {
		a.hostQueues.mu.Lock()
		defer a.hostQueues.mu.Unlock()
		return !a.hostQueues.running[to]
	})
}

// 届いたのに答えが返らなかったレターを同じ中身で送り直すと、また答えが無ければまた下書きに戻り、受け手の常駐を起動し直したあとでも、受け手の郵便は 1 通のまま
func TestALetterSentAgainAfterNoAnswerArrivesOnce(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	var lost atomic.Bool
	lost.Store(true)
	loseMessageAnswers(t, b, a, &lost)
	id := sendLetter(t, a, b.selfHostID(), "二度")
	unanswered := func() bool {
		l := heldRecords[letterSeen](t, a, outboxLetter)[id]
		return l.State == "draft" && l.Undelivered == reasonNoAnswer
	}
	waitFor(t, "the letter goes back to a draft", unanswered)
	sendDraftAgain(t, a, b.selfHostID(), id, "二度")
	waitFor(t, "the letter goes back to a draft again", unanswered)

	// 起動し直した常駐は、置き場所に残した物だけを覚えている
	b.mu.Lock()
	b.performed, b.received = recent[Performed]{}, recentKept[receivedID]{}
	err := b.loadReceived()
	b.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	lost.Store(false)
	sendDraftAgain(t, a, b.selfHostID(), id, "二度")
	if l := heldRecords[letterSeen](t, a, outboxLetter)[id]; l.State != "sent" {
		t.Fatalf("letter = %+v", l)
	}
	if n := len(heldRecords[mailSeen](t, b, mailSubject)); n != 1 {
		t.Fatalf("%d mails", n)
	}
}

// 断った封筒は覚えない: 同じ id でも、断りの元が直っていれば受ける
func TestARefusedEnvelopeCanBeReceivedLater(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	env := Envelope{
		ID: "e1", From: WorkroomAddress{Host: a.selfHostID()}, To: WorkroomAddress{Host: b.selfHostID()}, Sender: "user", Plugin: "@matomezu/base",
		Receiver: &engine.ReceiverDestination{Receiver: "@matomezu/base:mail-receive"}, Args: json.RawMessage(`{"title":"","body":""}`),
	}
	if got := b.receiveEnvelope(env); got.OK {
		t.Fatalf("answer to a letter without a title = %+v", got)
	}
	env.Args = json.RawMessage(`{"title":"題","body":""}`)
	if got := b.receiveEnvelope(env); !got.OK {
		t.Fatalf("answer after it was fixed = %+v", got)
	}
}

// 受けた封筒の覚えはホストごとに receivedPerHost 件までで、1 つのホストの物が増えても、ほかのホストの物は忘れない。ペアリングを解いたホストの物は忘れる
func TestReceivedEnvelopesAreKeptPerHost(t *testing.T) {
	t.Parallel()
	h := &Hub{}
	h.keepReceivedHeld(receivedID{Host: "b", ID: "only"})
	for i := range receivedPerHost + 1 {
		h.keepReceivedHeld(receivedID{Host: "a", ID: strconv.Itoa(i)})
	}
	has := func(host, id string) bool {
		_, ok := h.received.get(receivedID{Host: host, ID: id}.key())
		return ok
	}
	if !has("b", "only") || has("a", "0") || !has("a", "1") || !has("a", strconv.Itoa(receivedPerHost)) {
		t.Fatalf("kept %d envelopes, not the newest of each host", h.received.len())
	}
	h.followPeerLines(map[string]bool{"b": true}, nil)
	if !has("b", "only") || h.received.len() != 1 {
		t.Fatalf("kept %d envelopes after a host was unpaired", h.received.len())
	}
}
