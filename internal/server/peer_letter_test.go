package server

// 人への郵便（base の送信箱のレターと郵便を受けるレシーバー mail-receive）: このレシーバーは留守受けレシーバーなので、受け手の窓が無くても、
// そのホストのプラグインメッセージを受けるにしていなくても受ける。添えた画像は、受け手のホストが送ったホストから取る（peer_asset.go）

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

const (
	outboxLetterSend = "@matomezu/base:outbox-letter-send"
	mailSubject      = "@matomezu/base:mail"
	outboxLetter     = "@matomezu/base:outbox-letter"
)

// sendLetter は、a の窓の利用者が、ホスト to の利用者へ題 title と画像 images のレターを送り、レターの id を返す
func sendLetter(t *testing.T, a *Hub, to, title string, images ...string) string {
	t.Helper()
	m := map[string]any{"addressee": to, "title": title, "body": "本文"}
	if len(images) > 0 {
		m["images"] = images
	}
	args, _ := json.Marshal(m)
	p := performOne(outboxLetterSend, args, nil)
	p.Client = "window-1"
	out, err := a.Perform(p)
	if err != nil || !out.OK {
		t.Fatalf("outbox-letter-send = %+v, %v", out, err)
	}
	var r struct {
		Letter string `json:"letter"`
	}
	if err := json.Unmarshal(out.Result, &r); err != nil || r.Letter == "" {
		t.Fatalf("outbox-letter-send result = %s, %v", out.Result, err)
	}
	return r.Letter
}

// heldRecords は、h のレコードのうち種類 kind の物を、中身を読んで返す
func heldRecords[T any](t *testing.T, h *Hub, kind string) map[string]T {
	t.Helper()
	records, _ := h.Records()
	out := map[string]T{}
	for id, raw := range records[kind] {
		var v T
		if err := json.Unmarshal(raw, &v); err != nil {
			t.Fatal(err)
		}
		out[id] = v
	}
	return out
}

type mailSeen struct {
	SenderKind string `json:"senderKind"`
	FromHost   string `json:"fromHost"`
	Props      struct {
		Title  string   `json:"title"`
		Images []string `json:"images"`
	} `json:"props"`
}

type letterSeen struct {
	State       string `json:"state"`
	Undelivered string `json:"undelivered"`
}

func TestALetterArrivesWithoutAWindowAndWithoutAcceptingPayloads(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	_, _, a, b := pairedWorlds(t)
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.mu.Unlock()
	info, err := a.ImportAsset(rasterBytes(t, "png", 5, 4))
	if err != nil {
		t.Fatal(err)
	}
	id := sendLetter(t, a, b.selfHostID(), "崩れ", info.Asset)
	var got mailSeen
	waitFor(t, "b keeps the letter as mail", func() bool {
		for _, m := range heldRecords[mailSeen](t, b, mailSubject) {
			got = m
			return true
		}
		return false
	})
	if got.SenderKind != "user" || got.FromHost != a.selfHostID() || got.Props.Title != "崩れ" || len(got.Props.Images) != 1 || got.Props.Images[0] != info.Asset {
		t.Fatalf("mail = %+v", got)
	}
	if asset, err := b.Asset(info.Asset); err != nil || asset == nil {
		t.Fatalf("b has not taken the image: %v", err)
	}
	if l := heldRecords[letterSeen](t, a, outboxLetter)[id]; l.State != "sent" {
		t.Fatalf("letter = %+v", l)
	}
	// 運び終えた封筒の画像は、もう配らない（答えを受けたあとにやめるので、待つ）
	waitFor(t, "a stops lending the image", func() bool {
		a.hostQueues.mu.Lock()
		defer a.hostQueues.mu.Unlock()
		return len(a.hostQueues.lent) == 0
	})
}

// 運ぶ側が答えを待ちきれずに同じ封筒を送り直しても（行っている最中でも、受けたあとでも）、郵便は 1 通だけ出来て、どちらにも受けたと答える
func TestTheSameLetterEnvelopeIsReceivedOnce(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	_, _, a, b := pairedWorlds(t)
	env := Envelope{
		ID: "e1", From: WorkroomAddress{Host: a.selfHostID()}, To: WorkroomAddress{Host: b.selfHostID()}, Sender: "user", Plugin: "@matomezu/base",
		Receiver: &engine.ReceiverDestination{Receiver: "@matomezu/base:mail-receive"}, Args: json.RawMessage(`{"title":"二度","body":""}`),
	}
	answers := make(chan MessageSent, 3)
	for range 2 {
		go func() { answers <- b.receiveEnvelope(env) }()
	}
	for range 2 {
		if got := <-answers; !got.OK {
			t.Fatalf("answer = %+v", got)
		}
	}
	if got := b.receiveEnvelope(env); !got.OK {
		t.Fatalf("answer after it was received = %+v", got)
	}
	if n := len(heldRecords[mailSeen](t, b, mailSubject)); n != 1 {
		t.Fatalf("%d mails", n)
	}
}

// 留守受けレシーバーでなければ、窓が無い間は no-window で断る。印のレシーバーが返事の封筒を受けることも無い
func TestOnlyUnattendedReceiversSkipTheWindowCheck(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	_, _, a, b := pairedWorlds(t)
	b.mu.Lock()
	b.windowsGoneAt = time.Now().Add(-2 * windowGrace)
	b.mu.Unlock()
	to := WorkroomAddress{Host: b.selfHostID()}
	from := WorkroomAddress{Host: a.selfHostID()}
	mail := &engine.ReceiverDestination{Receiver: "@matomezu/base:mail-receive"}
	if !b.unattendedReceiver(Envelope{Receiver: mail}) {
		t.Fatal("mail-receive is not an unattended receiver")
	}
	if b.unattendedReceiver(Envelope{Receiver: mail, InReplyTo: "r1"}) {
		t.Fatal("a reply counts as unattended")
	}
	other := Envelope{ID: "e1", From: from, To: to, Sender: "user", Plugin: "ex16", Receiver: &engine.ReceiverDestination{Receiver: "ex16:tally-add"}, Args: json.RawMessage("{}")}
	if got := b.receiveEnvelope(other); got.Reason != reasonNoWindow {
		t.Fatalf("other receiver = %+v", got)
	}
}

// 送ったホストは、運んで答えを待つ封筒が名乗った画像だけを、その封筒を受けるホストに配る
func TestPeerAssetsAreLentOnlyForTheEnvelope(t *testing.T) {
	t.Parallel()
	crossesHosts(t)
	as, _, a, b := pairedWorlds(t)
	info, err := a.ImportAsset(rasterBytes(t, "png", 3, 3))
	if err != nil {
		t.Fatal(err)
	}
	other, err := a.ImportAsset(rasterBytes(t, "png", 2, 5))
	if err != nil {
		t.Fatal(err)
	}
	done := a.lendAssets(delivery{toHost: b.selfHostID(), envelope: Envelope{ID: "e1", Assets: []string{info.Asset}}})
	defer done()
	e := b.entrance.Load()
	c, base, ok := b.peerTarget(e, a.selfHostID())
	if !ok {
		t.Fatal("b does not know where a listens")
	}
	for _, x := range []struct {
		name, id, envelope string
		want               int
	}{
		{"the named image", info.Asset, "e1", http.StatusOK},
		{"an image the envelope did not name", other.Asset, "e1", http.StatusNotFound},
		{"an envelope not being carried", info.Asset, "e2", http.StatusNotFound},
	} {
		resp, err := c.Get(base + "/peer/v1/assets/" + x.id + "?envelope=" + x.envelope)
		if err != nil {
			t.Fatalf("%s: %v", x.name, err)
		}
		resp.Body.Close()
		if resp.StatusCode != x.want {
			t.Errorf("%s: answered %d", x.name, resp.StatusCode)
		}
	}
	// ペアリングの鍵を持たない者（ふつうの HTTP）には配らない
	resp, err := http.Get(as.URL + "/peer/v1/assets/" + info.Asset + "?envelope=e1")
	if err == nil {
		resp.Body.Close()
		if resp.StatusCode == http.StatusOK {
			t.Error("served the image without a paired host")
		}
	}
}
