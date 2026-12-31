package server

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ビジターにも開く口は、何も書かず窓の様子にも関わらない読み取りの口だけ。ほかの画面の口は、ビジターの画面 cookie では visitor-refused で断る
// （口は server.go の登録から読むので、口を足したら、ここに書き足さなくても確かめられる）
func TestVisitorsUseOnlyTheRoutesOpenToThem(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p})
	code, _ := p.NewBrowserCode()
	secret, ok := p.RedeemBrowserCode(code, Visit{})
	if !ok {
		t.Fatal("the visitor's code is not taken")
	}
	visitor := map[string]string{"Cookie": strings.Split(testCookie(s.URL), "=")[0] + "=" + secret}
	var open []string
	for _, rt := range screenRoutes(t) {
		method, path, wrap := rt.method, rt.path, rt.wrap
		body := ""
		if method == "POST" {
			body = `{}`
		}
		if wrap == "screenForVisitors" || wrap == "screenForDrawing" {
			open = append(open, rt.pattern)
			if path == "/api/events" {
				continue // つながったまま返らない（つながることは TestAVisitorWindowIsNotAWindow が確かめる）
			}
			if code, body := send(t, method, s.URL+path, body, visitor); code == 403 {
				t.Errorf("%s %s for a visitor = 403 %s", method, path, body)
			}
			continue
		}
		headers := visitor
		if path == "/api/assets" || path == "/api/screen-plugins/stage-zip" || path == "/api/archive/preview" || path == "/api/archive/import" { // バイト列を受ける口
			headers = map[string]string{"Cookie": visitor["Cookie"], "Content-Type": octetStream}
		}
		if code, body := send(t, method, s.URL+path, body, headers); code != 403 || body != "visitor-refused" {
			t.Errorf("%s %s for a visitor = %d %q; want 403 visitor-refused", method, path, code, body)
		}
	}
	slices.Sort(open)
	want := []string{"GET /api/assets/{id}", "GET /api/data", "GET /api/events", "GET /api/plugins/{id}/files/{path...}", "GET /api/plugins/{id}/{file}", "GET /api/search", "POST /api/hold"}
	if !slices.Equal(open, want) {
		t.Errorf("routes open to visitors = %v; want %v", open, want)
	}
}

// routeOfScreen は、server.go に登録した画面の口（/api/ の下）の 1 つ: パターン・メソッド・道（ワイルドカードは x）・包み
type routeOfScreen struct{ pattern, method, path, wrap string }

// screenRoutes は、server.go に登録した画面の口を、登録から読む（口を足したら、テストに書き足さなくても確かめられる）
func screenRoutes(t *testing.T) []routeOfScreen {
	t.Helper()
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	out := screenRoutesIn(string(src))
	if len(out) < 10 {
		t.Fatalf("read only %d screen routes from server.go", len(out))
	}
	return out
}

// screenRoutesIn は、Go の文 src に登録した画面の口
func screenRoutesIn(src string) []routeOfScreen {
	placeholder := regexp.MustCompile(`\{[a-z]+\}`)
	var out []routeOfScreen
	for _, m := range regexp.MustCompile(`mux\.Handle\("(GET|POST) (/api/[^"]+)", o\.(screen|screenByWindow|screenNotInPane|screenForVisitors|screenForDrawing|drawOnly|paneOnly)\(`).FindAllStringSubmatch(src, -1) {
		out = append(out, routeOfScreen{m[1] + " " + m[2], m[1], placeholder.ReplaceAllString(m[2], "x"), m[3]})
	}
	return out
}

// ビジターの窓は窓に数えない: hello で役を知らせ、ビジターの窓にも見せる物の知らせは届くが、承認待ちの AI 間メッセージは届かず、AI の view・show の先にも、窓の数にもならない
func TestAVisitorWindowIsNotAWindow(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	if e := <-v.ch; e.name != "hello" || !strings.Contains(string(e.data), `"role":"visitor"`) {
		t.Fatalf("hello = %s %s", e.name, e.data)
	}
	h.mu.Lock()
	if h.window() != nil || h.latestPending() || len(h.clients) != 0 {
		t.Error("a visitor window is a window for the AI's view and show")
	}
	h.mu.Unlock()
	if !h.noWindow(time.Now().Add(time.Hour)) {
		t.Error("a visitor window is counted as a window")
	}
	h.mu.Lock()
	h.pendingChangedHeld()
	h.broadcastVisitors("plugins", map[string]any{})
	h.mu.Unlock()
	if e := <-v.ch; e.name != "plugins" {
		t.Errorf("a visitor window got %s", e.name)
	}
}

// 画面コードは、いつもビジターの役の鍵を渡す（本文に役を書いても変わらない）。鍵の上限は役ごと
func TestTheBrowserCodeGivesAVisitorKey(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p})
	for _, body := range []string{`{}`, `{"role":"user"}`} {
		code, got := send(t, "POST", s.URL+"/api/screen/code", body, nil)
		var out struct {
			Code string `json:"code"`
		}
		if code != 200 || json.Unmarshal([]byte(got), &out) != nil {
			t.Fatalf("code for %s = %d %s", body, code, got)
		}
		secret, ok := p.RedeemBrowserCode(out.Code, Visit{})
		if k, found := p.find(secret, Visit{}); !ok || !found || k.Role != CookieRoleVisitor {
			t.Errorf("the key of a code for %s = %+v", body, k)
		}
	}
	if maxCookieKeys[CookieRoleVisitor] != 100 || maxCookieKeys[CookieRoleUser] != 20 {
		t.Errorf("max keys = %v", maxCookieKeys)
	}
}

// ビジターの窓の読み物は、書庫・アノテーション・プラグインと、見せる種類のレコード・値を渡す設定の項目だけ。参加者の様子・ホスト・更新などは渡さない
func TestAVisitorReadsOnlyWhatVisitorsSee(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	store, err := storage.OpenSQLite(filepath.Join(t.TempDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	cleanup(t, func() { store.Close() })
	s, hub := newServerOn(t, Options{Cookies: p}, store)
	hub.SetAIPrograms([]AIProgram{{ID: "x", Title: "X", Command: "x add"}})
	code, _ := p.NewBrowserCode()
	secret, _ := p.RedeemBrowserCode(code, Visit{})
	visitor := map[string]string{"Cookie": strings.Split(testCookie(s.URL), "=")[0] + "=" + secret}
	read := func(headers map[string]string) map[string]json.RawMessage {
		code, body := send(t, "GET", s.URL+"/api/data", "", headers)
		var data map[string]json.RawMessage
		if code != 200 || json.Unmarshal([]byte(body), &data) != nil {
			t.Fatalf("data = %d %s", code, body)
		}
		return data
	}
	user, seen := read(nil), read(visitor)
	for k := range seen {
		if !slices.Contains([]string{"pages", "folders", "settings", "annotations", "recordAnnotations", "bookAnnotations", "records", "counters", "plugins", "enabledPlugins", "pluginClosures", "unreadableBooks"}, k) {
			t.Errorf("a visitor reads %s", k)
		}
	}
	if got := string(user["aiPrograms"]); got != `[{"id":"x","title":"X","command":"x add","asksHookTrust":false}]` {
		t.Errorf("the user's aiPrograms = %s", got)
	}
	if _, ok := user["participantCalls"]; !ok {
		t.Fatal("the user's data has no participantCalls; the test reads nothing hidden")
	}
	var records map[string]json.RawMessage
	_ = json.Unmarshal(seen["records"], &records)
	hub.mu.Lock()
	for subject := range records {
		if !hub.kinds[subject].Visitor {
			t.Errorf("a visitor reads the records of %s", subject)
		}
	}
	shownKinds := 0
	for _, k := range hub.kinds {
		if k.Visitor {
			shownKinds++
		}
	}
	hub.mu.Unlock()
	if shownKinds == 0 || shownKinds == len(hub.kinds) {
		t.Errorf("kinds shown to visitors = %d of %d", shownKinds, len(hub.kinds))
	}
	if string(seen["settings"]) != "{}" {
		t.Errorf("settings: user %s, visitor %s", user["settings"], seen["settings"])
	}
}

// ビジターの窓に渡す追加プラグインは、有効の物の、画面を組むのに要る物だけ（利用者の窓には、どの物も、インストール元も渡す）
func TestAVisitorReadsOnlyWhatDrawsThePlugins(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	s, hub := newServerOn(t, Options{Cookies: p}, joinStore(t))
	on, off := copyDir(t, ex2Dir, func(_, text string) string { return text }), copyDir(t, "../../test/added-plugins/ex3", func(_, text string) string { return text })
	installAt(t, s, on)
	if _, err := hub.InstallPlugin(pathSource(off), false); err != nil {
		t.Fatal(err)
	}
	if got := pluginStates(hub); len(got) != 2 || !got["ex2"] || got["ex3"] {
		t.Fatalf("plugins on = %v", got)
	}
	code, _ := p.NewBrowserCode()
	secret, _ := p.RedeemBrowserCode(code, Visit{})
	_, user := send(t, "GET", s.URL+"/api/data", "", nil)
	status, body := send(t, "GET", s.URL+"/api/data", "", map[string]string{"Cookie": strings.Split(testCookie(s.URL), "=")[0] + "=" + secret})
	var seen struct {
		Plugins        []map[string]any    `json:"plugins"`
		PluginClosures map[string][]string `json:"pluginClosures"`
	}
	if status != 200 || json.Unmarshal([]byte(body), &seen) != nil {
		t.Fatalf("data = %d %s", status, body)
	}
	for _, text := range []string{filepath.Base(filepath.Dir(on)), "ex3"} {
		if !strings.Contains(user, text) {
			t.Fatalf("the user's data has no %q; the test reads nothing hidden", text)
		}
		if strings.Contains(body, text) {
			t.Errorf("a visitor's data has %q", text)
		}
	}
	_, version := hub.Plugins()
	if want := []map[string]any{{"id": "ex2", "version": "1.0.0", "title": "Example 2", "ui": fmt.Sprintf("api/plugins/ex2/ui.js?v=%d", version)}}; !reflect.DeepEqual(seen.Plugins, want) {
		t.Errorf("plugins for a visitor = %v, want %v", seen.Plugins, want)
	}
	if want := map[string][]string{"ex2": {}}; !reflect.DeepEqual(seen.PluginClosures, want) {
		t.Errorf("closures for a visitor = %#v, want %#v", seen.PluginClosures, want)
	}
}

// ビジターの窓には、全部の窓への知らせ（参加者の様子など）は届かず、ビジターの窓にも見せる物の知らせ（broadcastVisitors）だけが届く
func TestAVisitorWindowGetsOnlyWhatVisitorsSee(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	<-v.ch // hello
	h.mu.Lock()
	h.broadcast("participant-calls", map[string]any{})
	h.broadcastVisitors("plugins", map[string]any{})
	// 見せる物の無い知らせは送らない
	h.broadcastChanged(map[string]any{"pages": []map[string]any{}, "window": "c1",
		"records": []map[string]any{{"subject": "@matomezu/base:mail", "id": "m", "record": json.RawMessage(`{}`)}}})
	h.broadcastChanged(map[string]any{"pages": []map[string]any{{"id": "p", "page": json.RawMessage(`{}`), "version": 1}}, "folders": []any{}, "books": []string{}, "window": "c1", "results": []any{},
		"records": []map[string]any{{"subject": "@matomezu/base:mail", "id": "m", "record": json.RawMessage(`{}`)}}, "counters": map[string]map[string]int64{"@matomezu/base:mail": {"": 1}}})
	h.mu.Unlock()
	if e := <-v.ch; e.name != "plugins" {
		t.Fatalf("a visitor window got %s", e.name)
	}
	e := <-v.ch
	var changed map[string]json.RawMessage
	if e.name != "changed" || json.Unmarshal(e.data, &changed) != nil {
		t.Fatalf("changed = %s %s", e.name, e.data)
	}
	if _, ok := changed["window"]; ok || string(changed["records"]) != "[]" || string(changed["counters"]) != "{}" {
		t.Errorf("changed for a visitor = %s", e.data)
	}
}

// プラグインの変わりの知らせは、利用者の窓には移した物なども届き、ビジターの窓には版だけが届く
func TestAVisitorWindowIsToldOnlyThatThePluginsChanged(t *testing.T) {
	t.Parallel()
	store := joinStore(t)
	putBook(t, store, `{"id":"flow","title":"F","lineup":[{"kind":"page","id":"fp","type":"ex2:flow","title":"P","paper":"@matomezu/base:a4","orientation":"landscape","items":[]}]}`)
	h, err := NewHub(store, testEngine(t))
	if err != nil {
		t.Fatal(err)
	}
	h.SetPluginsDir(filepath.Join(t.TempDir(), "plugins"))
	if _, err := h.InstallPlugin(pathSource(ex2Dir), false); err != nil {
		t.Fatal(err)
	}
	user := h.Join("k")
	visitor := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(user.conn); h.Leave(visitor) })
	told := func(ch <-chan event) string {
		for {
			select {
			case e := <-ch:
				if e.name == "plugins" {
					return string(e.data)
				}
			case <-time.After(10 * time.Second):
				t.Fatal("no plugins notice came")
			}
		}
	}
	enablePlugins(t, h, `["ex2"]`)
	if got := told(user.ch); !strings.Contains(got, `"returned":1`) {
		t.Errorf("the user's window is told %s", got)
	}
	_, version := h.Plugins()
	if got, want := told(visitor.ch), fmt.Sprintf(`{"version":%d}`, version); got != want {
		t.Errorf("a visitor window is told %s, want %s", got, want)
	}
}

// 利用者が行った書き込み（ページの物・郵便・設定）の changed は、ビジターの窓には、ページと、値を渡す設定の項目だけが届く（郵便のレコードと、渡さない設定の項目は届かない）。
// 読み物（GET /api/data）も同じに削る
func TestAVisitorWindowSeesARealWriteTrimmed(t *testing.T) {
	t.Parallel()
	hub, _, c := bulkHub(t)
	v := hub.JoinVisitor("k")
	cleanup(t, func() { hub.Leave(v) })
	<-v.ch // hello
	done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/paper:item-place", `{"item":"@matomezu/box:shape-nest-box","at":{"x":1,"y":2}}`, &engine.On{Page: "p1"}, "k1"),
		step("@matomezu/base:mail-send", `{"from":"x","title":"t"}`, nil),
		step("@matomezu/base:settings-set", `{"values":{"@matomezu/base:skin":"@matomezu/base:dark","@matomezu/base:keys":{"added":[],"removed":[]}}}`, nil),
	}, Client: c.id, Seq: 1})
	if err != nil || !done.OK {
		t.Fatalf("perform = %+v, %v", done, err)
	}
	if own := drained(c); len(own) == 0 || !strings.Contains(string(own[0].data), "@matomezu/base:keys") {
		t.Fatalf("the user's window got %v; the test hides nothing", own)
	}
	e := <-v.ch
	var changed struct {
		Pages    []struct{ ID string }      `json:"pages"`
		Settings map[string]json.RawMessage `json:"settings"`
		Records  []json.RawMessage          `json:"records"`
		Client   string                     `json:"client"`
	}
	if e.name != "changed" || json.Unmarshal(e.data, &changed) != nil {
		t.Fatalf("visitor got %s %s", e.name, e.data)
	}
	if len(changed.Pages) != 1 || changed.Pages[0].ID != "p1" || len(changed.Records) != 0 || changed.Client != "" ||
		string(changed.Settings["@matomezu/base:skin"]) != `"@matomezu/base:dark"` || changed.Settings["@matomezu/base:keys"] != nil {
		t.Fatalf("changed for a visitor = %s", e.data)
	}
	if len(drained(&client{conn: v})) != 0 {
		t.Fatal("a visitor window got more than changed")
	}
	settings, _ := hub.Data()
	data := hub.VisitorData(map[string]any{"settings": settings, "participantCalls": map[string]string{}})
	shown, _ := data["settings"].(json.RawMessage)
	if _, ok := data["participantCalls"]; ok || !strings.Contains(string(shown), "skin") || strings.Contains(string(shown), "keys") {
		t.Fatalf("data for a visitor = %v %s", data, shown)
	}
}

// ビジターに返すアセットは、見せる物（ページ・値を渡す設定の項目・見せる種類のレコード）が指す物だけ。見せない種類のレコードだけが指す物と、どこからも指されない物は返さない
func TestAVisitorGetsOnlyTheAssetsOfWhatItSees(t *testing.T) {
	t.Parallel()
	h, _ := hubAt(t, filepath.Join(t.TempDir(), "data.db"))
	asset := func(w int) string {
		a, err := h.ImportAsset(rasterBytes(t, "png", w, 3))
		if err != nil {
			t.Fatal(err)
		}
		return a.Asset
	}
	avatar, peer, loose := asset(3), asset(4), asset(5)
	args, _ := json.Marshal(map[string]any{"values": map[string]any{"@matomezu/base:avatar": avatar}})
	if out, err := h.Perform(performOne("@matomezu/base:settings-set", args, nil)); err != nil || !out.OK {
		t.Fatalf("settings-set: %v %+v", err, out)
	}
	const pairedHost = "@matomezu/network:paired-host"
	h.mu.Lock()
	if kind, ok := h.kinds[pairedHost]; !ok || kind.Visitor {
		t.Fatalf("paired hosts: known %v, shown to visitors %v", ok, kind.Visitor)
	}
	if h.recordTables[pairedHost] == nil {
		h.recordTables[pairedHost] = map[string]recordEntry{}
	}
	h.recordTables[pairedHost]["h1"] = recordEntry{body: json.RawMessage(`{"avatar":"` + peer + `"}`), version: 1}
	h.mu.Unlock()
	for id, want := range map[string]bool{avatar: true, peer: false, loose: false} {
		if seen, err := h.VisitorSeesAsset(id); err != nil || seen != want {
			t.Errorf("visitor sees %s = %v, %v; want %v", id, seen, err, want)
		}
	}
}

// 中を見せると名乗らないバックヤード（定義の無い物も）の行と中の物は、ビジターの窓に渡さない: 読み物からも変わりの知らせからも除き
// （渡していない物は、消した知らせにもしない）、アノテーション・持つページにも数えない。中を見せると名乗ったバックヤード（チケット履歴）の中は渡す
func TestAVisitorDoesNotSeeTheInsideOfAnUnshownBackyard(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	<-v.ch // hello
	h.mu.Lock()
	yard := func(id, def string) {
		h.folders[id] = newFolderRow(json.RawMessage(`{"folderRole":"backyard","id":"`+id+`","backyard":"`+def+`","lineup":[]}`), 1)
	}
	yard("hidden-yard", "@someone/else:secret")
	yard("shown-yard", "@matomezu/base:worker-books")
	for book, at := range map[string]string{"hidden-book": "hidden-yard", "shown-book": "shown-yard"} {
		h.folders[book] = newFolderRow(json.RawMessage(`{"folderRole":"book","id":"`+book+`","lineup":[]}`), 1)
		h.places[book] = at
	}
	h.pages["hidden-page"] = row{body: json.RawMessage(`{"id":"hidden-page"}`), version: 1}
	h.pages["shown-page"] = row{body: json.RawMessage(`{"id":"shown-page"}`), version: 1}
	h.places["hidden-page"], h.places["shown-page"] = "hidden-book", "shown-book"
	if err := h.loadVisitorShown(); err != nil {
		t.Fatal(err)
	}
	pages, folders := h.tables()
	data := h.forVisitor(map[string]any{
		"pages": pages, "folders": folders,
		"annotations": map[string]json.RawMessage{"hidden-page": json.RawMessage(`[]`), "shown-page": json.RawMessage(`[]`)},
	}, visitorData)
	h.broadcastChanged(map[string]any{
		"pages": []map[string]any{
			{"id": "hidden-page", "page": json.RawMessage(`{}`), "version": 2},
			{"id": "shown-page", "page": json.RawMessage(`{}`), "version": 2},
			{"id": "gone", "removed": true, "version": 3},
		},
		"folders": []map[string]any{}, "books": []string{"hidden-book", "shown-book"},
	})
	h.mu.Unlock()
	ids := func(v any) []string {
		out := []string{}
		switch rows := v.(type) {
		case []storage.Page:
			for _, r := range rows {
				out = append(out, r.ID)
			}
		case []storage.Folder:
			for _, r := range rows {
				out = append(out, r.ID)
			}
		case map[string]json.RawMessage:
			for id := range rows {
				out = append(out, id)
			}
		}
		slices.Sort(out)
		return out
	}
	for k, want := range map[string]string{
		"pages": "shown-page", "folders": "shown-book shown-yard", "annotations": "shown-page",
	} {
		if got := strings.Join(ids(data[k]), " "); !strings.HasSuffix(got, want) || strings.Contains(got, "hidden") {
			t.Errorf("%s for a visitor = %s", k, got)
		}
	}
	e := <-v.ch
	var changed struct {
		Pages []map[string]any `json:"pages"`
		Books []string         `json:"books"`
	}
	if e.name != "changed" || json.Unmarshal(e.data, &changed) != nil {
		t.Fatalf("visitor got %s %s", e.name, e.data)
	}
	if len(changed.Pages) != 1 || changed.Pages[0]["id"] != "shown-page" || changed.Pages[0]["removed"] != nil ||
		!slices.Equal(changed.Books, []string{"shown-book"}) || strings.Contains(string(e.data), "hidden") || strings.Contains(string(e.data), "gone") {
		t.Errorf("changed for a visitor = %s", e.data)
	}
	if extra := drained(&client{conn: v}); len(extra) != 0 {
		t.Errorf("a visitor window also got %v", extra)
	}
	held, _, _ := h.Hold(v.id, []string{"hidden-book", "shown-book"}, nil)
	if len(held) != 1 || held[0]["id"] != "shown-page" {
		t.Errorf("held for a visitor = %v", held)
	}
}

// ビジターの窓に渡したページが見せないバックヤードへ移ったら、消した知らせを 1 度だけ送る
func TestAVisitorIsToldOnceWhenAPageItSawMovesIntoAnUnshownBackyard(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	<-v.ch // hello
	h.mu.Lock()
	h.folders["hidden-yard"] = newFolderRow(json.RawMessage(`{"folderRole":"backyard","id":"hidden-yard","backyard":"@someone/else:secret","lineup":[]}`), 1)
	h.pages["p"] = row{body: json.RawMessage(`{"id":"p"}`), version: 1}
	h.places["p"] = storage.HomeID
	if err := h.loadVisitorShown(); err != nil {
		t.Fatal(err)
	}
	page := func(v int) map[string]any {
		return map[string]any{"pages": []map[string]any{{"id": "p", "page": json.RawMessage(`{}`), "version": v}}}
	}
	h.broadcastChanged(page(2))
	h.places["p"] = "hidden-yard"
	h.broadcastChanged(page(3))
	h.broadcastChanged(page(4))
	h.mu.Unlock()
	for i, want := range []string{`"page":{"unheld":true}`, `"removed":true`} {
		if e := <-v.ch; e.name != "changed" || !strings.Contains(string(e.data), want) {
			t.Errorf("change %d for a visitor = %s %s", i, e.name, e.data)
		}
	}
	if extra := drained(&client{conn: v}); len(extra) != 0 {
		t.Errorf("a visitor window also got %v", extra)
	}
}

// ビジターの窓が 1 つも無い間に見せないバックヤードへ移った物は、あとで来たビジターの窓に、消した知らせとしても送らない
func TestALaterVisitorIsNotToldOfWhatMovedIntoAnUnshownBackyardWhileNoVisitorWasThere(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	first := h.JoinVisitor("k")
	<-first.ch // hello
	h.mu.Lock()
	h.folders["hidden-yard"] = newFolderRow(json.RawMessage(`{"folderRole":"backyard","id":"hidden-yard","backyard":"@someone/else:secret","lineup":[]}`), 1)
	h.pages["p"] = row{body: json.RawMessage(`{"id":"p"}`), version: 1}
	h.places["p"] = storage.HomeID
	if err := h.loadVisitorShown(); err != nil {
		t.Fatal(err)
	}
	change := func(v int) {
		h.broadcastChanged(map[string]any{"pages": []map[string]any{{"id": "p", "page": json.RawMessage(`{}`), "version": v}}})
	}
	change(2)
	h.mu.Unlock()
	h.Leave(first)
	h.mu.Lock()
	h.places["p"] = "hidden-yard"
	change(3)
	h.mu.Unlock()
	later := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(later) })
	<-later.ch // hello
	h.mu.Lock()
	change(4)
	h.mu.Unlock()
	if got := drained(&client{conn: later}); len(got) != 0 {
		t.Errorf("a later visitor window got %v", got)
	}
}

// ゴミ箱とその中の物は、どこから捨てた物でもビジターの窓に見せない。見せないバックヤードかゴミ箱から、読めない物のフォルダへ移った物も見せない（並びからも除く）
func TestAVisitorDoesNotSeeTheTrashNorWhatLeftAnUnshownPlace(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.folders["hidden-yard"] = newFolderRow(json.RawMessage(`{"folderRole":"backyard","id":"hidden-yard","backyard":"@someone/else:secret","lineup":[]}`), 1)
	h.folders[storage.TrashID] = newFolderRow(json.RawMessage(`{"folderRole":"trash","id":"`+storage.TrashID+`","lineup":[`+
		`{"kind":"book","id":"secret-book","trashed":"t","from":["hidden-yard"]},{"kind":"book","id":"thrown-book","trashed":"t","from":["`+storage.HomeID+`"]}]}`), 1)
	h.folders[storage.UnreadableID] = newFolderRow(json.RawMessage(`{"folderRole":"unreadable","id":"`+storage.UnreadableID+`","lineup":[`+
		`{"entry":{"kind":"book","id":"lost-book","workKey":{"subject":"s","id":"r"}},"from":["hidden-yard"],"after":"none","code":"W027","moved":"t"},`+
		`{"entry":{"kind":"book","id":"lost-thrown","trashed":"t","from":["`+storage.HomeID+`"]},"from":["`+storage.TrashID+`"],"after":"none","code":"W027","moved":"t"},`+
		`{"entry":{"kind":"book","id":"lost-open"},"from":["`+storage.HomeID+`"],"after":"none","code":"W027","moved":"t"}]}`), 1)
	for id, at := range map[string]string{
		"secret-book": storage.TrashID, "thrown-book": storage.TrashID,
		"lost-book": storage.UnreadableID, "lost-thrown": storage.UnreadableID, "lost-open": storage.UnreadableID,
	} {
		h.folders[id] = newFolderRow(json.RawMessage(`{"folderRole":"book","id":"`+id+`","lineup":[]}`), 1)
		h.places[id] = at
	}
	if err := h.loadVisitorShown(); err != nil {
		t.Fatal(err)
	}
	_, folders := h.tables()
	data, _ := json.Marshal(h.forVisitor(map[string]any{"folders": folders}, visitorData))
	for _, hidden := range []string{"secret-book", "thrown-book", "lost-book", "lost-thrown", "hidden-yard", `"id":"` + storage.TrashID} {
		if strings.Contains(string(data), hidden) {
			t.Errorf("a visitor window got %s: %s", hidden, data)
		}
	}
	if !strings.Contains(string(data), "lost-open") {
		t.Errorf("a visitor window did not get lost-open: %s", data)
	}
}

// ブックを捨てると、開いているビジターの窓に、ブックの行も中のページも消した知らせが届き、戻すと、どちらの行もまた届く
func TestAVisitorWindowLosesATrashedBookAndGetsItBack(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	store, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	putBook(t, store, boxed)
	store.Close()
	hub, s := hubAt(t, path)
	room := hub.workroomOfParticipant(joinedAI(t, s)[aiwire.ParticipantHeader])
	c := hub.Join("")
	cleanup(t, func() { hub.Leave(c.conn) })
	if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{
		step("@matomezu/base:note-add", `{"workroom":"`+room+`","anchors":["a"],"text":"x","removeOnRead":false}`, &engine.On{Page: "p1"}, "n1"),
		step("@matomezu/base:note-add", `{"workroom":"`+room+`","anchors":["b1"],"text":"x","removeOnRead":false}`, &engine.On{Book: "b1"}, "n2"),
	}, Client: c.id}); err != nil || !done.OK {
		t.Fatalf("note-add = %+v, %v", done, err)
	}
	v := hub.JoinVisitor("k")
	cleanup(t, func() { hub.Leave(v) })
	<-v.ch // hello
	hub.mu.Lock()
	inside := []string{}
	for id := range hub.pages {
		if slices.Contains(hub.foldersAbove(id), "b1") {
			inside = append(inside, id)
		}
	}
	pages, folders := hub.tables()
	hub.forVisitor(map[string]any{"pages": pages, "folders": folders}, visitorData)                   // 窓が読み物を読んだ
	notes := map[string]json.RawMessage{"p1": hub.annotations["p1"], "b1": hub.bookAnnotations["b1"]} // 窓が持つアノテーション（画面と同じく、届いた並びで入れ替える。行が消えても残る）
	hub.mu.Unlock()
	if len(inside) == 0 {
		t.Fatal("the book has no page: the test checks nothing")
	}
	if notes["p1"] == nil || notes["b1"] == nil {
		t.Fatalf("the notes were not put: %s", notes)
	}
	type rowOf struct {
		ID      string
		Removed bool
		Page    json.RawMessage
		Folder  json.RawMessage
	}
	perform := func(action, args string) map[string]rowOf {
		t.Helper()
		if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step(action, args, nil)}, Client: c.id}); err != nil || !done.OK {
			t.Fatalf("%s = %+v, %v", action, done, err)
		}
		got := drained(&client{conn: v})
		if len(got) != 1 || got[0].name != "changed" {
			t.Fatalf("after %s a visitor window got %v", action, got)
		}
		var changed struct {
			Pages, Folders               []rowOf
			Annotations, BookAnnotations map[string]json.RawMessage
		}
		if err := json.Unmarshal(got[0].data, &changed); err != nil {
			t.Fatal(err)
		}
		maps.Copy(notes, changed.Annotations)
		maps.Copy(notes, changed.BookAnnotations)
		rows := map[string]rowOf{}
		for _, r := range slices.Concat(changed.Pages, changed.Folders) {
			rows[r.ID] = r
		}
		if strings.Contains(string(got[0].data), `"version":null`) {
			t.Errorf("after %s a visitor window got a row the screen cannot read: %s", action, got[0].data)
		}
		if _, told := rows[storage.TrashID]; told {
			t.Errorf("after %s a visitor window was told of the trash: %s", action, got[0].data)
		}
		return rows
	}
	thrown := perform("@matomezu/base:entry-trash", `{"entry":"b1"}`)
	for _, id := range append([]string{"b1"}, inside...) {
		if !thrown[id].Removed {
			t.Errorf("after trashing, a visitor window was not told that %s is gone: %+v", id, thrown)
		}
	}
	hub.mu.Lock()
	if hub.annotations["p1"] != nil || hub.bookAnnotations["b1"] != nil {
		t.Errorf("trashing kept the notes: %s, %s", hub.annotations["p1"], hub.bookAnnotations["b1"])
	}
	hub.mu.Unlock()
	back := perform("@matomezu/base:entry-restore", `{"entry":"b1"}`)
	if back["b1"].Folder == nil {
		t.Errorf("after restoring, a visitor window did not get the book: %+v", back)
	}
	for _, id := range inside {
		if back[id].Page == nil {
			t.Errorf("after restoring, a visitor window did not get %s: %+v", id, back)
		}
	}
	// ゴミ箱に入れたときに消えたアノテーションは、戻しても窓に出ない
	for id, list := range notes {
		if string(list) != "[]" {
			t.Errorf("after restoring, a visitor window still has the notes of %s: %s", id, list)
		}
	}
}

// 画像を置いたページを作り、アセットとページの id を返す。
func visitorImagePage(t *testing.T, h *Hub) (string, string) {
	t.Helper()
	put, err := h.ImportAsset(rasterBytes(t, "png", 6, 3))
	if err != nil {
		t.Fatal(err)
	}
	args, _ := json.Marshal(map[string]any{"folder": imagesFolder(t, h), "type": "@matomezu/image:image", "title": "a", "fields": map[string]any{"asset": put.Asset, "width": put.Width, "height": put.Height}})
	out, err := h.Perform(performOne("@matomezu/base:page-create", args, nil))
	if err != nil || !out.OK {
		t.Fatalf("page-create: %v %+v", err, out)
	}
	var made struct{ Page string }
	if err := json.Unmarshal(out.Result, &made); err != nil {
		t.Fatal(err)
	}
	return put.Asset, made.Page
}

// 捨てたページだけが指す画像は、捨てる前にビジターに返した物でも、ビジターに返さない
func TestAVisitorDoesNotGetTheImageOfATrashedPage(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	asset, page := visitorImagePage(t, h)
	if seen, err := h.VisitorSeesAsset(asset); err != nil || !seen {
		t.Fatalf("before trashing, a visitor sees the image = %v, %v", seen, err)
	}
	if done, err := h.Perform(Perform{Actions: []engine.BulkAction{step("@matomezu/base:entry-trash", `{"entry":"`+page+`"}`, nil)}}); err != nil || !done.OK {
		t.Fatalf("entry-trash: %v %+v", err, done)
	}
	if seen, err := h.VisitorSeesAsset(asset); err != nil || seen {
		t.Fatalf("after trashing, a visitor sees the image = %v, %v", seen, err)
	}
}

// 隠しページにしたページだけが指す画像は、隠す前にビジターに返した物でも、ビジターに返さない。隠しページでなくせば、また返す
func TestAVisitorDoesNotGetTheImageOfAPageMadeHidden(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	asset, page := visitorImagePage(t, h)
	sees := func(when string, want bool) {
		t.Helper()
		if seen, err := h.VisitorSeesAsset(asset); err != nil || seen != want {
			t.Fatalf("%s, a visitor sees the image = %v, %v; want %v", when, seen, err, want)
		}
	}
	write := func(hidden bool) {
		t.Helper()
		h.mu.Lock()
		defer h.mu.Unlock()
		old := h.pages[page]
		var body map[string]any
		if err := json.Unmarshal(old.body, &body); err != nil {
			t.Fatal(err)
		}
		delete(body, "hidden")
		if hidden {
			body["hidden"] = true
		}
		next, _ := json.Marshal(body)
		h.applyWrites(&writePlan{pages: []rowPut{{id: page, body: next, version: old.version + 1}}, quiet: true}, engine.Output{}, Perform{}, "", "")
	}
	sees("before hiding", true)
	write(true)
	sees("after hiding", false)
	write(false)
	sees("after showing it again", true)
}

// ビジターに返さないと答えたアセットは、書き込みがあるまで数え直さず、書き込みのあとは数え直す。置き場に無い id と形の違う id では数えない
func TestAVisitorGetsAnImageOnceSomethingShownPointsAtIt(t *testing.T) {
	t.Parallel()
	_, h := joinWorld(t, joinStore(t))
	page := firstPageOfNewBook(t, h)
	put, err := h.ImportAsset(rasterBytes(t, "png", 6, 3))
	if err != nil {
		t.Fatal(err)
	}
	sees := func(when, id string, want bool) {
		t.Helper()
		if seen, err := h.VisitorSeesAsset(id); err != nil || seen != want {
			t.Fatalf("%s: a visitor sees the image = %v, %v; want %v", when, seen, err, want)
		}
	}
	sees("nothing points at it", put.Asset, false)
	// 書き込みを通さずに指す物を足しても見つけない（数え直していない）
	h.mu.Lock()
	h.annotations[page] = json.RawMessage(`[{"id":"n1","annotation":"@matomezu/base:note","anchors":["x"],"props":{"workroom":"w1","text":"x","bubble":true,"addedAt":"2026-12-06T00:00:00.000Z","removeOnRead":false,"images":["` + put.Asset + `"]}}]`)
	h.mu.Unlock()
	sees("no write since the last count", put.Asset, false)
	args, _ := json.Marshal(map[string]any{"folder": imagesFolder(t, h), "type": "@matomezu/image:image", "title": "a", "fields": map[string]any{"asset": put.Asset, "width": put.Width, "height": put.Height}})
	if out, err := h.Perform(performOne("@matomezu/base:page-create", args, nil)); err != nil || !out.OK {
		t.Fatalf("page-create: %v %+v", err, out)
	}
	counted := h.visitorAssetsChanges
	sees("not in the store", strings.Repeat("0", 64), false)
	sees("not an id", "x", false)
	if h.visitorAssetsChanges != counted {
		t.Fatal("an id that is not in the store was counted for")
	}
	sees("after a write", put.Asset, true)
	if h.visitorAssetsChanges == counted {
		t.Fatal("not counted again after a write")
	}
}

// ビジターの窓には、見せると名乗った種類のアノテーション（伝言・マーク）だけを渡す（読み物も、アノテーションの知らせも）
func TestAVisitorSeesOnlyTheAnnotationsShownToVisitors(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	<-v.ch // hello
	list := json.RawMessage(`[{"id":"a1","annotation":"@matomezu/base:note","anchors":[],"props":{}},{"id":"a2","annotation":"@someone/else:secret","anchors":[],"props":{}}]`)
	h.mu.Lock()
	data := h.forVisitor(map[string]any{"annotations": map[string]json.RawMessage{"p": list}}, visitorData)
	h.broadcastAnnotations("p", list)
	h.mu.Unlock()
	shown, _ := data["annotations"].(map[string]json.RawMessage)
	if s := string(shown["p"]); !strings.Contains(s, "a1") || strings.Contains(s, "a2") {
		t.Errorf("annotations for a visitor = %s", s)
	}
	if e := <-v.ch; e.name != "annotations" || !strings.Contains(string(e.data), "a1") || strings.Contains(string(e.data), "a2") {
		t.Errorf("a visitor window got %s %s", e.name, e.data)
	}
}

// レコードのアノテーションは、ビジターの窓には、見せる種類のレコードの、見せる種類の物だけを渡す（知らせでは、見せる物が無くなったレコードも空の並びで残す）
func TestAVisitorGetsTheRecordNotesItSees(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	h.mu.Lock()
	defer h.mu.Unlock()
	shownKind, hiddenKind := "", ""
	for id, k := range h.kinds {
		if k.Visitor && k.BoundEntry == "" && shownKind == "" { // エントリに結び付く種類は、そのエントリを見せるかでも変わる
			shownKind = id
		} else if !k.Visitor && hiddenKind == "" {
			hiddenKind = id
		}
	}
	note := ""
	for id, shown := range h.visitorAnnotationKinds {
		if shown {
			note = id
			break
		}
	}
	if shownKind == "" || hiddenKind == "" || note == "" {
		t.Fatalf("kinds %q %q, note %q: the test hides nothing", shownKind, hiddenKind, note)
	}
	list := func(kinds ...string) json.RawMessage {
		rows := make([]string, len(kinds))
		for i, k := range kinds {
			rows[i] = `{"id":"a` + string(rune('0'+i)) + `","annotation":"` + k + `"}`
		}
		return json.RawMessage("[" + strings.Join(rows, ",") + "]")
	}
	got, _ := h.visitorRecordAnnotations([]engine.RecordAnnotations{
		{Subject: shownKind, ID: "r1", Annotations: list(note, "x:hidden")},
		{Subject: hiddenKind, ID: "r2", Annotations: list(note)},
		{Subject: shownKind, ID: "r3", Annotations: list("x:hidden")},
	}).([]engine.RecordAnnotations)
	if len(got) != 2 || got[0].ID != "r1" || string(got[0].Annotations) != string(list(note)) ||
		got[1].ID != "r3" || string(got[1].Annotations) != "[]" {
		t.Fatalf("record notes for a visitor = %+v", got)
	}
}

// ゴミ箱に入れたブックに結び付くレコード（アンサー控え）は、読み物・知らせ・名乗って取る中身・指す画像のどれでも、ビジターの窓に渡さない。捨てると消した知らせが届き、戻すとアノテーションと一緒にまた届く
func TestAVisitorDoesNotSeeTheAnswersOfATrashedBook(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "data.db")
	store, err := storage.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	putBook(t, store, boxed)
	const receipt = "@matomezu/base:answer-receipt"
	body := `{"id":"r1","book":"b1","title":"Q","workroom":"w1","answers":{},"sent":[],"openedAt":"t","submittedAt":"t","pages":[]}`
	if err := store.Apply(storage.Batch{Records: []storage.RecordWrite{{Subject: receipt, ID: "r1", Body: json.RawMessage(body),
		Keys: map[string]any{"book": "b1", "workroom": "w1", "submittedAt": "t"}}}}); err != nil {
		t.Fatal(err)
	}
	store.Close()
	hub, _ := hubAt(t, path)
	c := hub.Join("")
	cleanup(t, func() { hub.Leave(c.conn) })
	v := hub.JoinVisitor("k")
	cleanup(t, func() { hub.Leave(v) })
	<-v.ch // hello
	hub.mu.Lock()
	note := ""
	for id, shown := range hub.visitorAnnotationKinds {
		if shown {
			note = id
			break
		}
	}
	key := storage.RecordKey{Subject: receipt, Record: "r1"}
	hub.recordAnnotations[key] = json.RawMessage(`[{"id":"n1","annotation":"` + note + `"}]`)
	hub.mu.Unlock()
	// reads は、読み物と、名乗って取る中身と、画像を指す物に、控えが在るか（どれも同じ答えのはず）
	reads := func(when string, want bool) {
		t.Helper()
		records, _ := hub.Records("")
		_, held, _ := hub.Hold(v.id, nil, []engine.RecordRef{{Subject: receipt, ID: "r1"}})
		hub.mu.Lock()
		defer hub.mu.Unlock()
		data := hub.forVisitor(map[string]any{"records": records, "recordAnnotations": []engine.RecordAnnotations{{Subject: receipt, ID: "r1", Annotations: hub.recordAnnotations[key]}}}, visitorData)
		_, read := data["records"].(map[string]map[string]json.RawMessage)[receipt]["r1"]
		notes := len(data["recordAnnotations"].([]engine.RecordAnnotations)) == 1
		_, points := hub.pointingBodies(hub.visitorSees, hub.visitorSees, hub.visitorSeesRecord, hub.visitorAnnotationsOf).records[receipt]["r1"]
		if read != want || notes != want || (len(held) == 1) != want || points != want {
			t.Errorf("%s: read %v, notes %v, held %v, points %v; want %v", when, read, notes, len(held) == 1, points, want)
		}
	}
	type change struct {
		Records []struct {
			Subject, ID string
			Record      json.RawMessage
		}
		RecordAnnotations []engine.RecordAnnotations
	}
	perform := func(action string) change {
		t.Helper()
		if done, err := hub.Perform(Perform{Actions: []engine.BulkAction{step(action, `{"entry":"b1"}`, nil)}, Client: c.id}); err != nil || !done.OK {
			t.Fatalf("%s = %+v, %v", action, done, err)
		}
		got := drained(&client{conn: v})
		if len(got) != 1 || got[0].name != "changed" {
			t.Fatalf("after %s a visitor window got %v", action, got)
		}
		var out change
		if err := json.Unmarshal(got[0].data, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	hub.mu.Lock()
	pages, folders := hub.tables()
	hub.forVisitor(map[string]any{"pages": pages, "folders": folders}, visitorData)
	hub.mu.Unlock()
	reads("before trashing", true)
	if got := perform("@matomezu/base:entry-trash"); len(got.Records) != 1 || got.Records[0].ID != "r1" || string(got.Records[0].Record) != removedRecord {
		t.Errorf("after trashing, a visitor window was told %+v", got)
	}
	reads("in the trash", false)
	// 見せない間の変わりは、在ることも知らせない
	hub.mu.Lock()
	quiet := hub.changedForVisitor(map[string]any{"records": []map[string]any{{"subject": receipt, "id": "r1", "record": json.RawMessage(body), "version": int64(2)}},
		"recordAnnotations": []engine.RecordAnnotations{{Subject: receipt, ID: "r1", Annotations: hub.recordAnnotations[key]}}})
	hub.mu.Unlock()
	if !nothingIn(quiet) {
		t.Errorf("a change in the trash was told: %v", quiet)
	}
	got := perform("@matomezu/base:entry-restore")
	if len(got.Records) != 1 || !strings.Contains(string(got.Records[0].Record), `"title":"Q"`) {
		t.Errorf("after restoring, a visitor window was told %+v", got)
	}
	if len(got.RecordAnnotations) != 1 || !strings.Contains(string(got.RecordAnnotations[0].Annotations), "n1") {
		t.Errorf("after restoring, the notes told are %+v", got.RecordAnnotations)
	}
	reads("after restoring", true)
	// 渡した覚えが残っていても（捨てる間、種類のプラグインが切れていた）、戻したら渡す
	perform("@matomezu/base:entry-trash")
	hub.mu.Lock()
	hub.visitorHandedRecords[recordKey{receipt, "r1"}] = true
	hub.mu.Unlock()
	if got := perform("@matomezu/base:entry-restore"); len(got.Records) != 1 || len(got.RecordAnnotations) != 1 {
		t.Errorf("after restoring with a mark left, a visitor window was told %+v", got)
	}
}
