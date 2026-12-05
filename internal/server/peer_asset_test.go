package server

// 封筒が添えるアセットの形: レシーバー宛てだけが添えられ、数は envelopeAssetsMax まで、重ならず、どれもアセットの id の形。
// 上限は、送る側の画面とエンジンが断る数（web/src/core/def/payload.ts の PAYLOAD_ASSETS_MAX）と同じ

import (
	"fmt"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/umaxyon/matomezu/internal/engine"
)

func TestEnvelopeAssetsFitOnlyReceiverEnvelopes(t *testing.T) {
	t.Parallel()
	asset := func(n int) string { return fmt.Sprintf("%064x", n) }
	many := func(n int) []string {
		out := []string{}
		for i := range n {
			out = append(out, asset(i+1))
		}
		return out
	}
	for _, x := range []struct {
		name   string
		assets []string
		want   bool
	}{
		{"up to the limit", many(envelopeAssetsMax), true},
		{"over the limit", many(envelopeAssetsMax + 1), false},
		{"the same asset twice", []string{asset(1), asset(1)}, false},
		{"not an asset id", []string{"not-an-asset"}, false},
	} {
		if got := fitsAssets(x.assets); got != x.want {
			t.Errorf("%s: fitsAssets = %v", x.name, got)
		}
	}
	to := WorkroomAddress{Host: "h2"}
	receiver := Envelope{To: to, Sender: "user", Plugin: "@matomezu/base", Receiver: &engine.ReceiverDestination{Receiver: "@matomezu/base:mail-receive"}, Assets: many(1)}
	if !fitsBody(receiver) {
		t.Error("a receiver envelope with an asset does not fit")
	}
	message := Envelope{To: WorkroomAddress{Host: "h2", Workroom: "すずめ"}, Sender: "ai", Text: "hello", Assets: many(1)}
	if fitsBody(message) {
		t.Error("a message to a workroom fits with an asset")
	}
	message.Assets = nil
	if !fitsBody(message) {
		t.Error("a message to a workroom does not fit without an asset")
	}
}

// ほかのホストへ運ぶワークルーム宛ての文の上限は、プラグインが読む上限（web/src/core/def/payload.ts の PAYLOAD_HOST_TEXT_MAX）と同じ
func TestMessageTextMaxIsThePluginsLimit(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../web/src/core/def/payload.ts")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`PAYLOAD_HOST_TEXT_MAX = (\d+)`).FindStringSubmatch(string(b))
	if m == nil || m[1] != fmt.Sprint(messageTextMax) {
		t.Fatalf("PAYLOAD_HOST_TEXT_MAX = %v, messageTextMax = %d", m, messageTextMax)
	}
}

func TestEnvelopeAssetsMaxIsTheScreensLimit(t *testing.T) {
	t.Parallel()
	b, err := os.ReadFile("../../web/src/core/def/payload.ts")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`PAYLOAD_ASSETS_MAX = (\d+)`).FindStringSubmatch(string(b))
	if m == nil || strings.TrimSpace(m[1]) != fmt.Sprint(envelopeAssetsMax) {
		t.Fatalf("PAYLOAD_ASSETS_MAX = %v, envelopeAssetsMax = %d", m, envelopeAssetsMax)
	}
}
