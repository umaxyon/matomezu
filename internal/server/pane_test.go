package server

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// paneTab は、AI の会話が開いた内蔵ブラウザのタブ
type paneTab struct {
	t                    *testing.T
	url, session, cookie string
	key                  string
	panes                *PaneTabs
}

func (p *paneTab) tell(call aiwire.PaneCall) []string {
	p.t.Helper()
	call.Session = p.session
	body, _ := json.Marshal(call)
	code, got := send(p.t, "POST", p.url+"/"+aiwire.PanePath, string(body), map[string]string{"Authorization": "Bearer secret"})
	var out aiwire.PaneMarks
	if code != 200 || json.Unmarshal([]byte(got), &out) != nil {
		p.t.Fatalf("telling %+v = %d %s", call, code, got)
	}
	return out.Marks
}

// enterPaneTab は GET /pane を開き、文書の渡し状（無ければ空）と、受けた画面 cookie（無ければ空）を返す
func enterPaneTab(t *testing.T, url, mark, dest string) (grant, cookie string, res *http.Response) {
	t.Helper()
	req, _ := http.NewRequest("GET", url+"/pane?mark="+mark, nil)
	req.Header.Set("Sec-Fetch-Dest", dest)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	page, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if m := regexp.MustCompile(`name="matomezu-pane" content="([^"]*)"`).FindStringSubmatch(string(page)); m != nil {
		grant = m[1]
	}
	for _, c := range res.Cookies() {
		cookie = c.Name + "=" + c.Value
	}
	return grant, cookie, res
}

func newPaneTab(t *testing.T, o Options, session string) *paneTab {
	t.Helper()
	o.Panes = NewPaneTabs()
	s := newServerWith(t, o)
	p := &paneTab{t: t, url: s.URL, session: session, key: paneSecret, panes: o.Panes}
	marks := p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "open", Opens: 1})
	grant, cookie, _ := enterPaneTab(t, p.url, marks[0], "document")
	p.cookie = cookie
	if code, body := p.send("POST", "/api/pane/key", `{"grant":"`+grant+`"}`, "", ""); code != 200 || !strings.Contains(body, "true") {
		t.Fatalf("registering the key = %d %s", code, body)
	}
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Call: "open"})
	return p
}

// send は、タブの鍵と番号 input を添えて頼む（media が空なら JSON）
func (p *paneTab) send(method, path, body, input, media string) (int, string) {
	p.t.Helper()
	h := map[string]string{"Cookie": p.cookie, paneKeyHeader: p.key, paneInputHeader: input}
	if media != "" {
		h["Content-Type"] = media
	}
	return send(p.t, method, p.url+path, body, h)
}

// 内蔵ブラウザの窓は、どの書く口も、利用者が押したと分かる頼みだけを通す。口は登録から読むので、足した口もここで確かめられる
func TestThePaneWritesOnlyByTheUsersInput(t *testing.T) {
	t.Parallel()
	p := newPaneTab(t, Options{}, "a")
	routes := screenRoutes(t)
	src, err := os.ReadFile("backup.go")
	if err != nil {
		t.Fatal(err)
	}
	routes = append(routes, screenRoutesIn(string(src))...)
	var byWindow, notInPane []string
	for _, rt := range routes {
		body, media := "", ""
		if rt.method == "POST" {
			body = `{}`
			if slices.Contains([]string{"/api/assets", "/api/screen-plugins/stage-zip", "/api/archive/preview", "/api/archive/import"}, rt.path) {
				media = octetStream
			}
		}
		// 押した時の番号が無い頼み（AI が押した物・窓が自分で送った物）
		code, got := http.StatusOK, ""
		if rt.path != "/api/events" {
			code, got = p.send(rt.method, rt.path, body, "", media)
		}
		want := ""
		switch rt.wrap {
		case "screen":
			if rt.method == "POST" {
				want = string(PaneOldInput)
			}
		case "screenByWindow":
			byWindow = append(byWindow, rt.pattern)
		case "screenNotInPane":
			notInPane = append(notInPane, rt.pattern)
			want = paneNeedsUsualBrowser
		case "drawOnly":
			want = paneNeedsUsualBrowser
		}
		if want != "" && (code != 403 || got != want) {
			t.Errorf("%s without the user's input = %d %q; want 403 %s", rt.pattern, code, got, want)
		}
		if want == "" && code == 403 {
			t.Errorf("%s = 403 %s", rt.pattern, got)
		}
		// 鍵の無いタブは、読むだけの口のほかは何も使えない
		if slices.Contains([]string{"screen", "screenByWindow"}, rt.wrap) {
			if code, got := send(t, rt.method, p.url+rt.path, body, withMedia(map[string]string{"Cookie": p.cookie}, media)); code != 403 || got != string(PaneNoKey) {
				t.Errorf("%s without a key = %d %q; want 403 %s", rt.pattern, code, got, PaneNoKey)
			}
		}
	}
	slices.Sort(byWindow)
	slices.Sort(notInPane)
	if want := []string{"POST /api/ai-edit-tickets", "POST /api/asset-pages", "POST /api/log", "POST /api/page-users", "POST /api/screen-plugins/if-uninstalled", "POST /api/unreadable/if-off", "POST /api/view", "POST /api/warnings"}; !slices.Equal(byWindow, want) {
		t.Errorf("routes a window uses by itself = %v; want %v", byWindow, want)
	}
	if want := []string{"GET /api/developer-log", "GET /api/permission-asks/{id}", "GET /api/tool-denials/{id}", "POST /api/backup/restore", "POST /api/hosts/pair", "POST /api/permission-asks/answer", "POST /api/screen-plugins/install", "POST /api/update/run"}; !slices.Equal(notInPane, want) {
		t.Errorf("routes closed to the pane = %v; want %v", notInPane, want)
	}
}

func withMedia(h map[string]string, media string) map[string]string {
	if media != "" {
		h["Content-Type"] = media
	}
	return h
}

func TestThePaneTakesTheUsersInputBetweenTools(t *testing.T) {
	t.Parallel()
	p := newPaneTab(t, Options{}, "a")
	input := paneSeq(t, p.panes, p.key)
	ask := func(want string) {
		t.Helper()
		if code, got := p.send("POST", "/api/perform", `{}`, input, ""); want == "" && code == 403 || want != "" && (code != 403 || got != want) {
			t.Errorf("perform = %d %q; want %q", code, got, want)
		}
	}
	ask("")
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "click"})
	ask(string(PaneToolRunning))
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolEnd, Call: "click"})
	ask(string(PaneOldInput))
	input = paneSeq(t, p.panes, p.key)
	ask("")
	p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "js", Touches: true})
	ask(string(PaneNoKey))
}

// 内蔵ブラウザからは、ペアリングの受け入れを行えない（アクションの口を通るので、口でなくアクションで断る）
func TestThePaneDoesNotAcceptAPairing(t *testing.T) {
	t.Parallel()
	p := newPaneTab(t, Options{}, "a")
	bulk := `{"actions":[{"action":"@matomezu/network:pairing-accept","args":{},"on":{"record":"x"}}]}`
	for path, body := range map[string]string{"/api/perform": bulk, "/api/perform-bulks": `{"bulks":[` + bulk + `]}`} {
		if code, got := p.send("POST", path, body, paneSeq(t, p.panes, p.key), ""); code != 403 || got != paneNeedsUsualBrowser {
			t.Errorf("%s = %d %q; want 403 %s", path, code, got, paneNeedsUsualBrowser)
		}
	}
}

// 渡し状は、印で開いた文書にだけ、1 度だけ渡す。印の無いタブも、画面は開く（案内を出す）
func TestOnlyADocumentOpenedWithAMarkTakesAGrant(t *testing.T) {
	t.Parallel()
	panes := NewPaneTabs()
	s := newServerWith(t, Options{Panes: panes})
	marks := panes.Start("a", "open", false, 2, 1)
	if grant, cookie, _ := enterPaneTab(t, s.URL, marks[0], "empty"); grant != "" || cookie != "" {
		t.Error("a program that reads the address takes a grant")
	}
	grant, cookie, res := enterPaneTab(t, s.URL, marks[0], "document")
	if grant == "" || cookie == "" {
		t.Fatal("a marked document takes no grant")
	}
	if got := res.Header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q", got)
	}
	for _, mark := range []string{marks[0], "x", ""} {
		if grant, cookie, res := enterPaneTab(t, s.URL, mark, "document"); grant != "" || cookie != "" || res.StatusCode != 200 {
			t.Errorf("mark %q again = %q %q %d", mark, grant, cookie, res.StatusCode)
		}
	}
	// 知らせの口は、合言葉の無い頼みを受けない
	if code, _ := send(t, "POST", s.URL+"/"+aiwire.PanePath, `{"step":"start","session":"a","call":"c","opens":1}`, nil); code != 401 {
		t.Errorf("a call without the token = %d", code)
	}
}

// 内蔵ブラウザの窓だけが開いていても、許可の問いに答えられる窓があるとはみなさない（ほかの数え方では窓に数える）
func TestAPaneIsNotAWindowThatAnswersPermissions(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	later := time.Now().Add(time.Hour)
	pane := h.JoinPane("k")
	if h.noWindow(later) || !h.noAnsweringWindow(later) {
		t.Error("a pane window must count as a window, but not as one that answers permissions")
	}
	usual := h.Join("k")
	if h.noAnsweringWindow(later) {
		t.Error("a usual window answers permissions")
	}
	h.Leave(usual.conn)
	if now := time.Now(); h.noAnsweringWindow(now) || !h.noAnsweringWindow(now.Add(windowGrace)) {
		t.Error("the wait must last for the grace after the usual window left")
	}
	h.Leave(pane.conn)
}

// 重い操作を行えない窓と、鍵が無効になった窓から、ふだんのブラウザで開ける。コードは窓に返さない
func TestAPaneOpensTheUsualBrowser(t *testing.T) {
	t.Parallel()
	var opened []string
	p := newPaneTab(t, Options{URL: "http://screen/", Open: func(url string) error {
		opened = append(opened, url)
		return nil
	}}, "a")
	for range 2 {
		if code, got := p.send("POST", "/api/pane/open", `{}`, "", ""); code != 200 || strings.TrimSpace(got) != `{"ok":true}` {
			t.Fatalf("opening the usual browser = %d %s", code, got)
		}
		p.tell(aiwire.PaneCall{Step: aiwire.PaneToolStart, Call: "script", Touches: true})
	}
	if len(opened) != 2 || !strings.HasPrefix(opened[0], "http://screen/cookie?code=") {
		t.Errorf("opened %v", opened)
	}
}
