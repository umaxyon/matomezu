package server

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// ビジターにも開く口は、何も書かず窓の様子にも関わらない読み取りの口だけ。ほかの画面の口は、ビジターの画面 cookie では visitor-refused で断る
// （口は server.go の登録から読むので、口を足したら、ここに書き足さなくても確かめられる）
func TestVisitorsUseOnlyTheRoutesOpenToThem(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p})
	code, _ := p.NewBrowserCode(CookieRoleVisitor)
	secret, ok := p.RedeemBrowserCode(code, Visit{})
	if !ok {
		t.Fatal("the visitor's code is not taken")
	}
	visitor := map[string]string{"Cookie": strings.Split(testCookie(s.URL), "=")[0] + "=" + secret}
	var open []string
	placeholder := regexp.MustCompile(`\{[a-z]+\}`)
	for _, m := range regexp.MustCompile(`mux\.Handle\("(GET|POST) (/api/[^"]+)", o\.(screen|screenForVisitors)\(`).FindAllStringSubmatch(string(src), -1) {
		method, path, wrap := m[1], placeholder.ReplaceAllString(m[2], "x"), m[3]
		body := ""
		if method == "POST" {
			body = `{}`
		}
		if wrap == "screenForVisitors" {
			open = append(open, m[1]+" "+m[2])
			if path == "/api/events" {
				continue // つながったまま返らない（つながることは TestAVisitorWindowIsNotAWindow が確かめる）
			}
			if code, body := send(t, method, s.URL+path, body, visitor); code == 403 {
				t.Errorf("%s %s for a visitor = 403 %s", method, path, body)
			}
			continue
		}
		headers := visitor
		if path == "/api/assets" {
			headers = map[string]string{"Cookie": visitor["Cookie"], "Content-Type": octetStream}
		}
		if code, body := send(t, method, s.URL+path, body, headers); code != 403 || body != "visitor-refused" {
			t.Errorf("%s %s for a visitor = %d %q; want 403 visitor-refused", method, path, code, body)
		}
	}
	slices.Sort(open)
	want := []string{"GET /api/assets/{id}", "GET /api/data", "GET /api/events", "GET /api/plugins/{n}/{file}", "GET /api/search", "POST /api/hold"}
	if !slices.Equal(open, want) {
		t.Errorf("routes open to visitors = %v; want %v", open, want)
	}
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
	h.tellPendingHeld()
	h.broadcastAll("touched", map[string]any{})
	h.mu.Unlock()
	if e := <-v.ch; e.name != "touched" {
		t.Errorf("a visitor window got %s", e.name)
	}
}

// 画面コードは、頼んだ役（書かなければ利用者の役）の鍵を渡す。知らない役は出さない。鍵の上限は役ごと
func TestTheBrowserCodeCarriesTheRole(t *testing.T) {
	t.Parallel()
	p := NewScreenCookies(nil, nil)
	s := newServerWith(t, Options{Cookies: p})
	if code, body := send(t, "POST", s.URL+"/api/screen/code", `{"role":"admin"}`, nil); code != 400 {
		t.Errorf("an unknown role = %d %s", code, body)
	}
	for _, role := range []CookieRole{CookieRoleVisitor, CookieRoleUser} {
		body := `{"role":"` + string(role) + `"}`
		if role == CookieRoleUser {
			body = `{}`
		}
		code, got := send(t, "POST", s.URL+"/api/screen/code", body, nil)
		var out struct {
			Code string `json:"code"`
		}
		if code != 200 || json.Unmarshal([]byte(got), &out) != nil {
			t.Fatalf("code for %s = %d %s", role, code, got)
		}
		secret, ok := p.RedeemBrowserCode(out.Code, Visit{})
		if k, found := p.find(secret, Visit{}); !ok || !found || k.Role != role {
			t.Errorf("the key of a code for %s = %+v", role, k)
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
	code, _ := p.NewBrowserCode(CookieRoleVisitor)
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
		if !slices.Contains(visitorDataKeys, k) {
			t.Errorf("a visitor reads %s", k)
		}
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

// ビジターの窓には、全部の窓への知らせ（参加者の様子など）は届かず、ビジターの窓にも見せる物の知らせ（broadcastAll）だけが届く
func TestAVisitorWindowGetsOnlyWhatVisitorsSee(t *testing.T) {
	t.Parallel()
	h := emptyHub(t)
	v := h.JoinVisitor("k")
	cleanup(t, func() { h.Leave(v) })
	<-v.ch // hello
	h.mu.Lock()
	h.broadcast("participant-calls", map[string]any{})
	h.broadcastAll("touched", map[string]any{})
	h.broadcastChanged(map[string]any{"pages": []map[string]any{}, "folders": []any{}, "books": []string{}, "window": "c1", "results": []any{},
		"records": []map[string]any{{"subject": "@matomezu/base:mail", "id": "m", "record": json.RawMessage(`{}`)}}, "counters": map[string]map[string]int64{"@matomezu/base:mail": {"": 1}}})
	h.mu.Unlock()
	if e := <-v.ch; e.name != "touched" {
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
