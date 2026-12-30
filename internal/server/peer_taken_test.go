package server

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

// ペアリングした相手の封筒が断られたら、添えていた画像も運搬ファイルも、置き場にも一時ファイルにも残らない。受けた郵便が指さない物も置かない。
// 断りの元を直して同じ封筒を送り直せば、受けて、郵便が指す物を置く
func TestARefusedEnvelopeLeavesNothingItCarried(t *testing.T) {
	t.Parallel()
	_, _, a, b := pairedWorlds(t)
	page, inside := imagePage(t, a)
	card := packedCard(t, a, page)
	file := textOf(t, card["file"])
	info, err := a.ImportAsset(rasterBytes(t, "png", 8, 6))
	if err != nil {
		t.Fatal(err)
	}
	held := func() (assets, files int) {
		t.Helper()
		ids, err := b.store.AssetIDs()
		if err != nil {
			t.Fatal(err)
		}
		carried, err := b.store.CarryFileAssets()
		if err != nil {
			t.Fatal(err)
		}
		return len(ids), len(carried)
	}
	noTemp := func() {
		t.Helper()
		if left, err := os.ReadDir(b.tempDir); err != nil || len(left) != 0 {
			t.Fatalf("temp files left: %v, %v", left, err)
		}
	}
	envelope := func(id, args string, assets ...string) Envelope {
		return Envelope{
			ID: id, From: WorkroomAddress{Host: a.selfHostID()}, To: WorkroomAddress{Host: b.selfHostID()}, Sender: "user", Plugin: "@matomezu/base",
			Receiver: &engine.ReceiverDestination{Receiver: "@matomezu/base:mail-receive"}, Args: json.RawMessage(args), Assets: assets, CarryFile: file,
		}
	}
	send := func(env Envelope) MessageSent {
		defer a.lendAssets(delivery{toHost: b.selfHostID(), envelope: env})()
		return b.receiveEnvelope(env)
	}
	assets, files := held()
	for _, c := range []struct {
		name string
		env  Envelope
	}{
		{"the receiver refuses it", envelope("e1", `{"not-an-argument":1}`, info.Asset)},
		{"its second image cannot be taken", envelope("e2", `{"title":"x","body":""}`, info.Asset, strings.Repeat("a", 64))},
	} {
		if got := send(c.env); got.OK {
			t.Fatalf("%s: was received", c.name)
		}
		if n, m := held(); n != assets || m != files {
			t.Fatalf("%s: assets %d → %d, carry files %d → %d", c.name, assets, n, files, m)
		}
		noTemp()
	}
	// 受けた郵便が指さない物は、受けても置かない
	if got := send(envelope("e3", `{"title":"指さない","body":""}`, info.Asset)); !got.OK {
		t.Fatalf("an envelope whose letter points at nothing it carried = %+v", got)
	}
	if n, m := held(); n != assets || m != files {
		t.Fatalf("kept what the letter does not point at: assets %d → %d, carry files %d → %d", assets, n, files, m)
	}
	noTemp()
	args, err := json.Marshal(map[string]any{"title": "直した", "body": "", "images": []string{info.Asset}, "attachment": card})
	if err != nil {
		t.Fatal(err)
	}
	if got := send(envelope("e1", string(args), info.Asset)); !got.OK {
		t.Fatalf("sent again after the fix = %+v", got)
	}
	noTemp()
	for _, id := range []string{info.Asset, inside} {
		if has, err := b.store.HasAsset(id); err != nil || !has {
			t.Fatalf("the image %s is not kept: %v", id, err)
		}
	}
	if has, err := b.store.HasCarryFile(file); err != nil || !has {
		t.Fatalf("the carry file is not kept: %v", err)
	}
}
