package deliver

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// TestMain は、MATOMEZU_TEST_AGENTAPI_LOG が付いたとき、このテストの実行ファイル自身がハブの agentapi の代わりになる:
// 会話 gone は無く、broken は読めず、本文 refuse は断る。送った会話と本文は MATOMEZU_TEST_AGENTAPI_LOG に書く
func TestMain(m *testing.M) {
	if log := os.Getenv("MATOMEZU_TEST_AGENTAPI_LOG"); log != "" {
		args := os.Args[1:]
		switch {
		case len(args) == 3 && args[1] == "get-conversation-metadata":
			switch args[2] {
			case "gone":
				fmt.Println(`{"response": {}, "error": "rpc error: code = NotFound desc = not_found: trajectory not found"}`)
				os.Exit(1)
			case "broken":
				fmt.Println(`{"response": {}, "error": "rpc error: code = Unavailable desc = connection refused"}`)
				os.Exit(1)
			}
			fmt.Println(`{"response": {"conversationMetadata": {}}}`)
			os.Exit(0)
		case len(args) == 5 && args[1] == "send-message" && args[2] == "--":
			if args[4] == "refuse" {
				os.Exit(1)
			}
			_ = os.WriteFile(log, []byte(args[3]+"\n"+args[4]), 0o644)
			os.Exit(0)
		}
		os.Exit(2)
	}
	os.Exit(m.Run())
}

// 在る会話には送り、無い会話は Absent、読めない・断られたら Failed と答える
func TestDeliver(t *testing.T) {
	self, _ := os.Executable()
	log := filepath.Join(t.TempDir(), "sent")
	t.Setenv("MATOMEZU_TEST_AGENTAPI_LOG", log)
	ctx := context.Background()
	if got, err := Deliver(ctx, self, "c1", "--title=x\nworld"); got != agentio.Delivered || err != nil {
		t.Fatalf("c1: %v %v", got, err)
	}
	if b, _ := os.ReadFile(log); string(b) != "c1\n--title=x\nworld" {
		t.Errorf("sent %q", b)
	}
	if got, err := Deliver(ctx, self, "gone", "hello"); got != agentio.Absent || err != nil {
		t.Errorf("gone: %v %v", got, err)
	}
	for _, c := range [][2]string{{"broken", "hello"}, {"c1", "refuse"}} {
		if got, err := Deliver(ctx, self, c[0], c[1]); got != agentio.Failed || err == nil {
			t.Errorf("%v: %v %v", c, got, err)
		}
	}
}

// 無い会話は、ハブが答えた NotFound で見分ける（ほかの失敗は無い会話にしない）
func TestConversationMissing(t *testing.T) {
	notFound, err := os.ReadFile(filepath.Join("testdata", "agentapi-metadata-notfound.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !conversationMissing(notFound) {
		t.Error("NotFound is not read as missing")
	}
	for _, out := range []string{`{"error": "ANTIGRAVITY_LS_ADDRESS is not set"}`, `{"response": {}}`, "", "not json"} {
		if conversationMissing([]byte(out)) {
			t.Errorf("%q is read as missing", out)
		}
	}
}
