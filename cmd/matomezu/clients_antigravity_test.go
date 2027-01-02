package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	agyhub "github.com/umaxyon/matomezu/clients/antigravity/hub"
	agyprogram "github.com/umaxyon/matomezu/clients/antigravity/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// 開発の実行ファイルへ起動し直した子は、標準入力でなく、親が読んで環境変数に入れた入力を読む
func TestStdinAgyInputFromParent(t *testing.T) {
	t.Setenv(agyHookInputEnv, `{"hookEventName":"PreInvocation","conversationId":"c1","invocationNum":2}`)
	in := stdinAgyInput()
	if in.HookEventName != "PreInvocation" || in.ConversationID != "c1" || in.InvocationNum != 2 {
		t.Fatalf("got %+v", in)
	}
}

// 許可が足りなければ訊いてから書き、断られたら書かずに直し方を返す。足りていれば訊かない
func TestAgyAllowTools(t *testing.T) {
	f := agyprogram.SharedAllows(t.TempDir())
	if got := agyAllowTools(f, func(string) bool { return false }); got != agyprogram.AllowFixText {
		t.Fatalf("refused: %q", got)
	}
	if _, err := os.Stat(f.Path); err == nil {
		t.Fatal("wrote the settings though refused")
	}
	// 訊いている間にアプリが書いた物は残る
	app := func(question string) bool {
		if !strings.Contains(question, f.Path) {
			t.Errorf("the question does not name the file: %q", question)
		}
		_ = os.MkdirAll(filepath.Dir(f.Path), 0o755)
		return os.WriteFile(f.Path, []byte(`{"plugins":{"by-app":{}}}`), 0o600) == nil
	}
	if got := agyAllowTools(f, app); got != agyprogram.AllowedText {
		t.Fatalf("allowed: %q", got)
	}
	if data, _ := os.ReadFile(f.Path); !strings.Contains(string(data), "by-app") {
		t.Fatalf("lost what the app wrote: %s", data)
	}
	asked := false
	if got := agyAllowTools(f, func(string) bool { asked = true; return true }); got != "" || asked {
		t.Fatalf("again: %q asked=%v", got, asked)
	}
}

// プラグインを外すと、書いた許可を消したファイルだけを伝え、読めない設定は触らずに直し方を伝える
func TestAgyForgetTools(t *testing.T) {
	dir := t.TempDir()
	shared, cli := agyprogram.SharedAllows(dir), agyprogram.CLIAllows(dir)
	if got := agyForgetTools(shared, cli); len(got) != 0 {
		t.Fatalf("nothing written: %q", got)
	}
	agyAllowTools(shared, func(string) bool { return true })
	_ = os.MkdirAll(filepath.Dir(cli.Path), 0o755)
	_ = os.WriteFile(cli.Path, []byte(`{broken`), 0o600)
	got := agyForgetTools(shared, cli)
	if len(got) != 2 || !strings.HasPrefix(got[0], "removed") || !strings.Contains(got[1], cli.Path) || !strings.HasPrefix(got[1], "could not") {
		t.Fatalf("told %q", got)
	}
	if data, _ := os.ReadFile(cli.Path); string(data) != "{broken" {
		t.Fatalf("changed the settings it could not read: %s", data)
	}
}

// Antigravity の MCP は、選んだセッションの終わりを名乗り、呼び出しの _meta で会話を運ぶ
func TestAntigravityMCP(t *testing.T) {
	c := antigravityMCP("program", "/work")
	if c.SessionEndsWith != "program" || !c.sessions || c.DevDir != "/work" || !slices.Equal(c.MetaSession, agyprogram.MetaSession) || c.metaOwn != agyprogram.MetaOwnSession {
		t.Fatalf("%+v", c)
	}
	if antigravityMCP("", "/work").SessionEndsWith != "" {
		t.Fatal("named the end of the session")
	}
}

// CLI では matomezu run が知らせを渡す。Windows の実行ファイル名でもサイドカーは待つ
func TestAntigravitySidecarWatches(t *testing.T) {
	for _, c := range []struct {
		host, name string
		watch      bool
	}{
		{"", "", false},
		{"42", "agy", false},
		{"42", "agy.exe", false},
		{"42", "AGY.EXE", false},
		{"42", "language_server_windows_x64.exe", true},
	} {
		if got := antigravitySidecarWatches(c.host, c.name); got != c.watch {
			t.Errorf("host %q name %q: watch = %v, want %v", c.host, c.name, got, c.watch)
		}
	}
}

// サイドカーがつながるたびに、同じハブが受け持つ会話だけを調べ直して常駐に伝える
func TestAntigravitySidecarOpened(t *testing.T) {
	t.Setenv(home.EnvHome, t.TempDir())
	ids := make(chan string, 2)
	ids <- "A"
	ids <- "B"
	close(ids)
	hub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"conversations": []any{map[string]string{"id": <-ids}}})
	}))
	defer hub.Close()
	t.Setenv("ANTIGRAVITY_LS_ADDRESS", strings.TrimPrefix(hub.URL, "http://"))
	t.Setenv("ANTIGRAVITY_CSRF_TOKEN", "key")
	watch := agySidecarWatch("56864")
	if watch.Opened == nil || len(watch.Opened.waits) < 2 || !slices.Contains(watch.Refresh, aiwire.RefreshClear) {
		t.Fatal("missing opened retries or clear")
	}
	watch.Opened.waits = []time.Duration{0}
	var reports []aiwire.Opened
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var report aiwire.Opened
		if r.URL.Path != "/"+aiwire.OpenedPath || json.NewDecoder(r.Body).Decode(&report) != nil {
			t.Error("unexpected report")
		}
		reports = append(reports, report)
	}))
	defer srv.Close()
	for range 2 {
		watch.tellOpened(t.Context(), &home.Server{URL: srv.URL + "/"})
	}
	if len(reports) != 2 {
		t.Fatalf("reports = %v", reports)
	}
	for i, session := range []string{"A", "B"} {
		r := reports[i]
		if r.Host != "56864" || r.EndWithHost || !slices.Equal(r.Sessions, []string{session}) {
			t.Fatalf("report = %+v", r)
		}
	}
}

// サイドカーが検出した許可待ちの始まり・終わりを POST /api/ai/context-use に送る
func TestPostAgyPermission(t *testing.T) {
	var bodies []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/ai/context-use" {
			t.Errorf("path = %s", r.URL.Path)
		}
		var b map[string]any
		_ = json.NewDecoder(r.Body).Decode(&b)
		bodies = append(bodies, b)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer srv.Close()
	s := &home.Server{URL: srv.URL + "/"}
	if err := postAgyPermission(s, "42", "conv-1", aiwire.EventPermissionAsked, "call_1"); err != nil {
		t.Fatal(err)
	}
	if err := postAgyPermission(s, "42", "conv-1", aiwire.EventPermissionAnswered, ""); err != nil {
		t.Fatal(err)
	}
	if len(bodies) != 2 {
		t.Fatalf("bodies = %v", bodies)
	}
	if bodies[0]["sessionId"] != "conv-1" || bodies[0]["event"] != aiwire.EventPermissionAsked || bodies[0]["tool"] != "call_1" || bodies[0]["host"] != "42" {
		t.Fatalf("asked = %v", bodies[0])
	}
	if _, hasTool := bodies[1]["tool"]; hasTool || bodies[1]["event"] != aiwire.EventPermissionAnswered {
		t.Fatalf("answered = %v", bodies[1])
	}
}

// 常駐が受けなかった許可待ちの知らせは、失敗を返す（つながっていない・断られた・答えない）
func TestPostAgyPermissionTellsFailure(t *testing.T) {
	refusing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "no", http.StatusInternalServerError)
	}))
	defer refusing.Close()
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	for name, s := range map[string]*home.Server{
		"not connected": nil,
		"refused":       {URL: refusing.URL + "/"},
		"no answer":     {URL: closed.URL + "/"},
	} {
		if err := postAgyPermission(s, "42", "conv-1", aiwire.EventPermissionAsked, "call_1"); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

// 開発ビルドでは、非公開の口の壊れを 1 度だけ伝え、回復または別の壊れで再び伝えられるようにする
func TestAgyPermBrokenNoticeAndLog(t *testing.T) {
	dir := t.TempDir()
	err1 := agyhub.HubError{HubVersion: "hub-2.43.0", Endpoint: "GetSteps", Kind: "status-501"}
	logAgyPerm(dir, "broken: "+err1.String())
	rawLog, err := os.ReadFile(filepath.Join(dir, agyPermLogFile))
	if err != nil || !strings.Contains(string(rawLog), "status-501") {
		t.Fatalf("log = %q, err = %v", rawLog, err)
	}

	noteAgyPermBroken(dir, err1)
	if first := takeAgyPermBrokenNotice(dir); !strings.Contains(first, "status-501") {
		t.Fatalf("first notice = %q", first)
	}
	// 2 回目（同じ壊れの再記録後も含む）は繰り返さない
	noteAgyPermBroken(dir, err1)
	if second := takeAgyPermBrokenNotice(dir); second != "" {
		t.Fatalf("second notice should be empty, got %q", second)
	}
	// 回復後に再び壊れたらもう一度伝える
	clearAgyPermBroken(dir)
	noteAgyPermBroken(dir, err1)
	if again := takeAgyPermBrokenNotice(dir); !strings.Contains(again, "status-501") {
		t.Fatalf("after recovery notice = %q", again)
	}
}

// サイドカーは、文の無い会話のコンパクトの頼みもハブに渡し、失敗を compact として知らせる。常駐とのつなぎが切れたら失敗とは知らせない
func TestAgyRefreshRunnerCompacts(t *testing.T) {
	for _, c := range []struct {
		name    string
		address string
		cut     bool
		want    []string
	}{
		{"failure", "example.com:443", false, []string{"c1:compact:failed"}},
		{"connection cut", "127.0.0.1:1", true, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := newAgyRefreshRunner(agyhub.Client{Address: c.address, Token: "secret-tok"}, nil, t.TempDir())
			acks := make(chan string, 4)
			r.ack = func(_ *home.Server, session, mode, result string) { acks <- session + ":" + mode + ":" + result }
			r.compacted = func(_ *home.Server, session string) { acks <- session + ":compacted" }
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if c.cut {
				cancel()
			}
			r.handle(ctx, nil, aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshCompact})
			deadline := time.Now().Add(3 * time.Second)
			for r.busy() && time.Now().Before(deadline) {
				time.Sleep(time.Millisecond)
			}
			close(acks)
			var got []string
			for a := range acks {
				got = append(got, a)
			}
			if !slices.Equal(got, c.want) {
				t.Fatalf("acks = %v, want %v", got, c.want)
			}
		})
	}
}

// サイドカーは失敗時に鍵を漏らさずログを残し、refresh-ack（failed）を送る
func TestAgyRefreshRunnerFailureAcksAndLogs(t *testing.T) {
	homeDir := t.TempDir()
	var acks []string
	r := newAgyRefreshRunner(
		agyhub.Client{Address: "example.com:443", Token: "secret-tok", HubVersion: "2.43.0"},
		func(string) string { return "gemini-4-neon-high" },
		homeDir,
	)
	r.ack = func(_ *home.Server, session, mode, result string) {
		acks = append(acks, session+":"+mode+":"+result)
	}
	r.runOne(t.Context(), nil, aiwire.WatchRefresh{Session: "c1", Mode: aiwire.RefreshClear, Text: "matomezu: refreshed"})
	if !slices.Equal(acks, []string{"c1:clear:failed"}) {
		t.Fatalf("acks = %v", acks)
	}
	raw, err := os.ReadFile(filepath.Join(homeDir, agyRefreshLogFile))
	if err != nil || !strings.Contains(string(raw), "non-loopback") || strings.Contains(string(raw), "secret-tok") {
		t.Fatalf("log = %q err=%v", raw, err)
	}
}

// 大きな入力でも、末尾の会話 ID まで読む。
func TestStdinAgyInputLarge(t *testing.T) {
	t.Setenv(agyHookInputEnv, "")
	t.Setenv(reexecEnv, "1")
	t.Setenv(home.EnvHome, t.TempDir())
	f, err := os.CreateTemp(t.TempDir(), "hook")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(`{"lastUserInput":"` + strings.Repeat("a", 1<<20) + `","conversationId":"large"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Seek(0, 0); err != nil {
		t.Fatal(err)
	}
	old := os.Stdin
	os.Stdin = f
	defer func() { os.Stdin = old }()
	if in := stdinAgyInput(); in.ConversationID != "large" || len(in.LastUserInput) != 1<<20 {
		t.Fatalf("id=%q input length=%d", in.ConversationID, len(in.LastUserInput))
	}
}
