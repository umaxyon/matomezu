package server

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// AI が受け取る前に捨てた 1 通は、届かなかった結果の先を書いていれば、送ったホストでそれを 1 度だけ行う（承認した物・as-user のホストからの物・同じホストの物）
func TestDroppingAPayloadRunsItsUndelivered(t *testing.T) {
	t.Parallel()
	leave := func(t *testing.T, at *Hub, to string) {
		userDoes(t, at, "@matomezu/base:participant-remove", to)
	}
	overflow := func(_ *testing.T, at *Hub, to string) {
		at.mu.Lock()
		defer at.mu.Unlock()
		for range wakeQueueMax {
			at.enqueueWake(wakeItem{participant: to, kind: wakeHost, line: "matomezu: host"})
		}
	}
	for _, from := range []string{"approved", "as-user", "same host"} {
		for _, c := range []struct {
			name string
			drop func(*testing.T, *Hub, string)
		}{{"left", leave}, {"overflow", overflow}} {
			t.Run(from+" "+c.name, func(t *testing.T) {
				t.Parallel()
				a, b, aURL, _, id, to := pairedReceiverWorlds(t)
				at, host := b, fmt.Sprintf(`,"hostId":%q`, b.selfHostID())
				switch from {
				case "same host":
					at, host, to = a, "", joinedIn(t, aURL, "LA", "100", "SA", "s2")
					noticeOf(t, aURL, to)
				case "as-user":
					rec := b.pairedHostRecords()[0]
					if out, err := b.Perform(performOne("@matomezu/network:paired-host-requests-set", json.RawMessage(`{"requests":"as-user"}`), &engine.On{Record: rec.ID})); err != nil || !out.OK {
						t.Fatalf("requests-set = %+v, %v", out, err)
					}
					waitFor(t, "b takes a's messages as the user's", func() bool { _, asUser, _ := b.entrance.Load().peers.labelOf(rec.HostID); return asUser })
				}
				payload := fmt.Sprintf(`[{"to":{"workroom":"s2"%s},"id":"d1","text":"捨てる","undelivered":{"receiver":"ex16:tally-undelivered","on":%q}}]`, host, id)
				if out, err := a.Perform(fromWindow(payload, id)); err != nil || !out.OK {
					t.Fatalf("send = %+v, %v", out, err)
				}
				if from == "approved" {
					waitFor(t, "d1 waits for the approval", func() bool { return b.ApprovePending("d1") })
				}
				waitFor(t, "d1 is queued", func() bool {
					at.mu.Lock()
					defer at.mu.Unlock()
					return slices.ContainsFunc(at.wakeQueue[to], func(it wakeItem) bool { return it.envelope == "d1" })
				})
				c.drop(t, at, to)
				told := func() (n int) {
					_, log := tally(t, a, id)
					for _, l := range log {
						if strings.HasPrefix(l, "undelivered:d1:") {
							n++
						}
					}
					return n
				}
				waitFor(t, "the undelivered receiver of d1", func() bool { return told() > 0 })
				if _, log := tally(t, a, id); !slices.Contains(log, "undelivered:d1:dropped") {
					t.Fatalf("log = %q", log)
				}
				if n := told(); n != 1 {
					t.Fatalf("the undelivered receiver ran %d times", n)
				}
			})
		}
	}
}

// 同じホストの 1 通は、AI に渡したあとで AI が外れても、届かなかった結果の先を行わない
func TestATakenPayloadDoesNotRunItsUndelivered(t *testing.T) {
	t.Parallel()
	hub, b, _ := receiverWorldOn(t)
	if out, err := hub.Perform(fromWindow(`[]`, "")); err != nil || !out.OK {
		t.Fatalf("make a tally = %+v, %v", out, err)
	}
	id := tallies(hub)[0]
	hub.mu.Lock()
	room := ""
	rooms, _ := hub.workroomsHeld()
	records, _ := hub.participantsHeld()
	for _, r := range records {
		if r.ID == b {
			room = roomName(rooms, r.Workroom)
		}
	}
	hub.mu.Unlock()
	payload := fmt.Sprintf(`[{"to":{"workroom":%q},"id":"t1","text":"渡す","undelivered":{"receiver":"ex16:tally-undelivered","on":%q}}]`, room, id)
	if out, err := hub.Perform(fromWindow(payload, id)); err != nil || !out.OK {
		t.Fatalf("send = %+v, %v", out, err)
	}
	hub.mu.Lock()
	q := hub.wakeQueue[b]
	if len(q) == 0 || q[len(q)-1].failed == nil {
		hub.mu.Unlock()
		t.Fatalf("the queue = %+v", q)
	}
	q[len(q)-1].replied = time.Now() // 呼び出しの返事に載せた
	hub.mu.Unlock()
	userDoes(t, hub, "@matomezu/base:participant-remove", b)
	time.Sleep(200 * time.Millisecond)
	if _, log := tally(t, hub, id); slices.ContainsFunc(log, func(l string) bool { return strings.HasPrefix(l, "undelivered:") }) {
		t.Fatalf("log = %q", log)
	}
}

// 捨てた知らせの封筒は、同じ物が二度届いても先を 1 度だけ行い、送り手の AI には知らせない。訳を持たない封筒は承認待ちのまま終わった物、決めていない訳の封筒は受けない
func TestADroppedNoticeIsTakenOnce(t *testing.T) {
	t.Parallel()
	a, b, aURL, _, id, _ := pairedReceiverWorlds(t)
	s1 := joinedIn(t, aURL, "LA", "100", "SA", "s1")
	noticeOf(t, aURL, s1)
	bID := b.selfHostID()
	keep := func(envelope string) {
		a.mu.Lock()
		defer a.mu.Unlock()
		a.undeliveredWaits.keep(undeliveredWaitKey(bID, envelope), pendingReceive{envelope: envelope, participant: s1, from: engine.PayloadSender{Kind: "ai", Workroom: "s1"},
			undelivered: &engine.ReceiverDestination{Receiver: "ex16:tally-undelivered", On: id}, spent: new(int), plugin: "ex16"}, undeliveredWaitsMax)
		a.sentAway.keep(sentAwayKey(bID, envelope), sentAway{from: s1, to: "s2", gist: "x"}, seenEnvelopesMax)
	}
	notice := func(envelope, dropped string) Envelope {
		return Envelope{ID: "n-" + envelope, From: WorkroomAddress{Host: bID, Workroom: "s2"}, To: WorkroomAddress{Host: a.selfHostID(), Workroom: "s1"}, Text: "x", Sender: "ai",
			Cancel: envelope, Undelivered: true, Dropped: dropped}
	}
	keep("e1")
	keep("e2")
	for _, env := range []Envelope{notice("e1", dropLeft), notice("e1", dropLeft), notice("e2", "")} {
		if !a.receiveNotApproved(env) {
			t.Fatalf("%+v was left to the AI", env)
		}
	}
	waitFor(t, "both ran", func() bool {
		_, log := tally(t, a, id)
		return slices.Contains(log, "undelivered:e1:dropped") && slices.Contains(log, "undelivered:e2:cancelled")
	})
	a.receiveDropped(bID, droppedNotice{ID: "e1", Why: dropLeft})
	if got := noticeOf(t, aURL, s1); got != "" {
		t.Fatalf("s1 was told %q", got)
	}
	// 先をもう行って覚えの無い 1 通を捨てた知らせは、送った控えが無ければ、送り手の AI にも知らせない
	if !a.receiveNotApproved(notice("e3", dropLeft)) {
		t.Fatal("a dropped notice nobody remembers was left to the AI")
	}
	if got := noticeOf(t, aURL, s1); got != "" {
		t.Fatalf("s1 was told %q", got)
	}
	if _, log := tally(t, a, id); len(log) != 2 {
		t.Fatalf("log = %q", log)
	}
}
