package server

import (
	"net/http"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// 内蔵ブラウザの窓の口: 印の付いた番地を受け、タブの鍵を登録し、頼みごとに確かめる（決まりは pane_tabs.go）

const (
	// paneMeta は、内蔵ブラウザの窓だと画面が知る meta の name。中身は渡し状（無ければ空）
	paneMeta = "matomezu-pane"
	// paneKeyHeader と paneInputHeader は、頼みに添えるタブの鍵と、利用者が押した時の番号のヘッダ（web/src/host-client/pane.ts と同じ）
	paneKeyHeader   = "Matomezu-Pane-Key"
	paneInputHeader = "Matomezu-Pane-Input"
	// paneNeedsUsualBrowser は、内蔵ブラウザからは行えない操作を断る理由
	paneNeedsUsualBrowser = "usual-browser-only"
	// paneOpensMax は、1 つのツールの呼び出しに渡す印の数の上限
	paneOpensMax = 50
)

// paneOnly は、内蔵ブラウザの役のブラウザだけが使う口を包む（タブの鍵を登録する・番号を受け始める）
func (o Options) paneOnly(h http.HandlerFunc) http.Handler {
	return screenRoute{sameOrigin(o.withCookie(h, CookieRolePane))}
}

// withPaneKey は、内蔵ブラウザの役の頼みに、生きているタブの鍵を求める。byInput なら、書く頼みには、利用者が押した物と分かることも求める
func (o Options) withPaneKey(h http.HandlerFunc, byInput bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if roleOf(r) == CookieRolePane {
			key := r.Header.Get(paneKeyHeader)
			reads := r.Method == http.MethodGet || r.Method == http.MethodHead
			var why PaneRefusal
			if byInput && !reads {
				why = o.Panes.Check(key, r.Header.Get(paneInputHeader))
			} else if !o.Panes.Holds(key) {
				why = PaneNoKey
			}
			if why != "" {
				http.Error(w, string(why), http.StatusForbidden)
				return
			}
		}
		h(w, r)
	}
}

// paneMayPerform は、内蔵ブラウザの役の頼みのアクションバルクに、内蔵ブラウザからは行えないアクションが無いか（在れば断りを答えて false。どのバルクも行わない）
func (o Options) paneMayPerform(w http.ResponseWriter, r *http.Request, bulks ...Perform) bool {
	if roleOf(r) != CookieRolePane {
		return true
	}
	ids, err := o.Hub.engine.UsualBrowserActions()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return false
	}
	for _, p := range bulks {
		if slices.ContainsFunc(p.Actions, func(a engine.BulkAction) bool { return slices.Contains(ids, a.Action) }) {
			http.Error(w, paneNeedsUsualBrowser, http.StatusForbidden)
			return false
		}
	}
	return true
}

// enterPane は GET /pane?mark=…。印が合えば、内蔵ブラウザの役の画面 cookie と渡し状を付けて画面を答える。
// 合わなければ画面だけを答える（画面は、鍵が無いので案内を出す）
func (o Options) enterPane(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	grant := ""
	// 文書を開く頼みだけ（窓の中のプログラムが読みに来た物には、渡し状を渡さない）
	if r.Header.Get("Sec-Fetch-Dest") == "document" {
		if got, ok := o.Panes.Enter(r.URL.Query().Get("mark")); ok {
			grant = got
			if !o.Cookies.isPane(cookieSecret(r)) {
				setScreenCookie(w, r, o.Cookies.NewPane())
			}
		}
	}
	o.indexPage(grant)(w, r)
}

// paneKeyAPI は POST /api/pane/key（本文 {"grant"}。鍵はヘッダ）。渡し状と引き換えに、文書が作った鍵を受ける
func (o Options) paneKeyAPI(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Grant string `json:"grant"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	writeJSON(w, map[string]bool{"ok": o.Panes.Accept(in.Grant, r.Header.Get(paneKeyHeader))})
}

// paneState は、窓に知らせるタブの鍵の様子: 使えるか、今の番号、AI がツールを動かしているか
type paneState struct {
	Live    bool   `json:"live"`
	Input   string `json:"input,omitempty"`
	Running bool   `json:"running,omitempty"`
}

// paneListenAPI は POST /api/pane/listen（本文 {"client"}。鍵はヘッダ）。その窓へ、鍵が無効になるまで、番号が替わるたびに知らせる（知らせの名前は pane）
func (o Options) paneListenAPI(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Client string `json:"client"`
	}
	if !readJSON(w, r, &in) || !o.ownClient(w, r, in.Client) {
		return
	}
	key := r.Header.Get(paneKeyHeader)
	go func() {
		for {
			seq, running, changed, live := o.Panes.Now(key)
			if !o.Hub.tellPane(in.Client, paneState{live, seq, running}) || !live {
				return
			}
			<-changed
		}
	}()
	writeJSON(w, map[string]bool{"ok": true})
}

// tellPane は、窓 client にタブの鍵の様子を知らせる（窓がもう無ければ false）
func (h *Hub) tellPane(client string, s paneState) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	c, ok := h.conns[client]
	if ok {
		h.send(c, "pane", s)
	}
	return ok
}

// aiPane は、AI の会話の部品から: 内蔵ブラウザのツールの始まりと終わり、ターンの終わり
func (o Options) aiPane(w http.ResponseWriter, r *http.Request) {
	var call aiwire.PaneCall
	if !readJSON(w, r, &call) {
		return
	}
	answer := aiwire.PaneMarks{Marks: []string{}}
	switch tool := call.Call != ""; {
	case call.Session == "" || call.Opens < 0 || call.Opens > paneOpensMax:
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	case call.Step == aiwire.PaneToolStart && tool:
		o.Panes.Replace(call.Session, call.Host)
		if wait := o.Panes.Lingers(call.Session); call.Opens > 0 && wait > 0 {
			answer.Wait = int(wait/time.Second) + 1
			break
		}
		answer.Marks = o.Panes.Start(call.Session, call.Call, call.Touches, call.Opens, call.Steps)
	case call.Step == aiwire.PaneToolEnd && tool:
		o.Panes.End(call.Session, call.Call)
	case call.Step == aiwire.PaneTurnEnd || call.Step == aiwire.PaneInterrupt:
		o.Panes.Stop(call.Session, call.Step == aiwire.PaneInterrupt)
	default:
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	writeJSON(w, answer)
}
