package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// aiPanel は MCP のプロセスから受ける専用の口。画面 cookie を外に渡さない。
// 引換票も画面の答えも、AI に見せる結果には入れない（internal/mcp）。
func (o Options) aiPanel(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var in aiwire.PanelCall
	if !readJSON(w, r, &in) {
		return
	}
	if in.Step == "resource" {
		if o.Web != nil {
			if html, err := fs.ReadFile(o.Web, "panel.html"); err == nil {
				writeJSON(w, aiwire.PanelResult{State: "resource", Body: string(html)})
				return
			}
		}
		http.NotFound(w, r)
		return
	}
	if in.Session == "" || r.Header.Get(aiwire.CallSessionHeader) != in.Session {
		http.Error(w, "unknown conversation", 403)
		return
	}
	out, a := o.Panes.panelStep(in)
	if a != nil {
		switch in.Step {
		case "request":
			out = o.panelRequest(r.Context(), in)
		case "events", "sync":
			if in.Mode != "inline" {
				out = o.panelEvents(a, in)
			}
		}
	}
	writeJSON(w, out)
}

// 画面用の経路からはこの一覧の処理だけを呼ぶ。要求元のヘッダは引き継がない。
func (o Options) panelHandler(method, path string) (http.HandlerFunc, bool) {
	switch method + " " + path {
	case "GET api/data":
		return o.data, false
	case "GET api/search":
		return o.search(true), false
	case "POST api/ai-edit-tickets":
		return o.aiEditTicket, false
	case "POST api/log":
		return o.windowLog, false
	case "POST api/warnings":
		return o.warnings, false
	case "POST api/pane/open":
		return o.openAPI, true
	case "POST api/view":
		return o.view, false
	case "POST api/hold":
		return o.hold, false
	case "POST api/page-users":
		return o.pageUsers, false
	case "POST api/perform":
		return o.perform, true
	case "POST api/perform-bulks":
		return o.performBulks, true
	case "POST api/message/approve":
		return o.approveMessage, true
	case "POST api/message/cancel":
		return o.cancelMessage, true
	}
	return nil, false
}

type panelReply struct {
	bytes.Buffer
	header http.Header
	status int
}

func (p *panelReply) Header() http.Header  { return p.header }
func (p *panelReply) WriteHeader(code int) { p.status = code }

func (o Options) panelRequest(ctx context.Context, in aiwire.PanelCall) aiwire.PanelResult {
	result := aiwire.PanelResult{State: "ready", Status: 403, Body: paneNeedsUsualBrowser}
	u, err := url.Parse(in.Path)
	if err != nil || u.IsAbs() || u.Host != "" || u.Fragment != "" || u.RawPath != "" {
		return result
	}
	handler, input := o.panelHandler(in.Method, u.Path)
	if handler == nil {
		return result
	}
	ctx = context.WithValue(ctx, screenRoleKey{}, CookieRolePane)
	req, err := http.NewRequestWithContext(ctx, in.Method, in.Path, strings.NewReader(in.Body))
	if err != nil {
		return result
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(paneKeyHeader, in.Key)
	req.Header.Set(paneInputHeader, in.Input)
	// ownClient はこの文書にだけ結び付いた窓の番号を通す。
	req.AddCookie(&http.Cookie{Name: cookieName(req), Value: hashOf(in.Key)})
	reply := &panelReply{header: make(http.Header), status: http.StatusOK}
	o.withPaneKey(handler, input)(reply, req)
	result.Status = reply.status
	result.Body = reply.String()
	return result
}

// panelEvents は SSE と同じ窓の知らせを、画面から問い合わせた分だけ返す。
func (o Options) panelEvents(a *appPanel, in aiwire.PanelCall) aiwire.PanelResult {
	p := o.Panes
	p.mu.Lock()
	s := p.sessions[in.Session]
	if s == nil || s.panel != a || a.mode != "fullscreen" || a.serial != in.Serial {
		p.mu.Unlock()
		return aiwire.PanelResult{State: "refused"}
	}
	if in.Step == "events" {
		if a.cancel != nil {
			a.cancel()
		}
		c := o.Hub.JoinPane(hashOf(a.keyHash)).conn
		ctx, cancel := context.WithCancel(context.Background())
		a.window, a.cancel = c, cancel
		go o.watchPanel(ctx, c, a)
	}
	c := a.window
	p.mu.Unlock()
	out := aiwire.PanelResult{State: "ready"}
	if c == nil {
		return aiwire.PanelResult{State:"reconnect"}
	}
	state, _ := p.Now(in.Key)
	out.Events = append(out.Events, panelStateEvent(state))
	for range clientBuffer {
		select {
		case e, ok := <-c.ch:
			if !ok {
				return aiwire.PanelResult{State: "disconnected"}
			}
			out.Events = append(out.Events, aiwire.PanelEvent{Name: e.name, Data: string(e.data)})
		default:
			return out
		}
	}
	return out
}

func (o Options) watchPanel(ctx context.Context, c *conn, a *appPanel) {
	defer o.Hub.Leave(c)
	timer := time.NewTimer(panelSilence)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			p := o.Panes
			p.mu.Lock()
			left := panelSilence - p.now().Sub(a.seen)
			if a.window != c || left <= 0 {
				if a.window == c {
					a.window = nil
					a.cancel = nil
					delete(p.keys, a.keyHash)
				}
				p.mu.Unlock()
				return
			}
			p.mu.Unlock()
			timer.Reset(left)
		}
	}
}

func panelStateEvent(s paneState) aiwire.PanelEvent {
	data, _ := json.Marshal(s)
	return aiwire.PanelEvent{Name: "pane", Data: string(data)}
}
