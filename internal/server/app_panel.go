package server

import (
	"context"
 "maps"
 "slices"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// appPanel は会話につき 1 つ。PaneTabs.mu で守る。横の表示を閉じても文書は会話内で生き続ける。
// 文書を見失ったときは、次の表示要求でも勝手に 2 枚目を作らない。
type appPanel struct {
	ticketHash string
	expires    time.Time
	keyHash    string
	serial     uint64
	mode       string
	seen       time.Time
	reveal     bool
	window     *conn
	cancel     context.CancelFunc
}

func (s *paneSession) cancelPanelLocked() {
	if a := s.panel; a != nil && a.cancel != nil {
		a.cancel()
	}
	if s.panel!=nil {s.panel=&appPanel{}}
}

const panelSilence = 15 * time.Second

// panelStep は表示の予約、引換、画面からの各要求の検査を直列に行う。
// 文書の鍵は横の間だけ通常のタブと同じ入力検査に使える。会話内では再表示の問い合わせだけを許す。
func (p *PaneTabs) panelStep(in aiwire.PanelCall) (aiwire.PanelResult, *appPanel) {
	p.mu.Lock()
	defer p.mu.Unlock()
	denied := aiwire.PanelResult{State: "refused"}
	if in.Session == "" {
		return denied, nil
	}
	now := p.now()
	s := p.sessions[in.Session]
	if in.Step == "show" {
		// 表示ツールの開始をフックから受け取れない会話には、引換票を発行しない。
  if s==nil || !slices.ContainsFunc(slices.Collect(maps.Values(s.running)),func(r paneRun)bool{return r.panel && r.ends.After(now)}) {
   return aiwire.PanelResult{State:"unguarded"},nil
  }
		if s.panel == nil {
			if p.touchedLocked(in.Session) {
				return denied, nil
			}
			ticket := randomHex()
			s.panel = &appPanel{ticketHash: hashOf(ticket), expires: now.Add(paneMarkTTL)}
			return aiwire.PanelResult{State: "open", Ticket: ticket}, nil
		}
		a := s.panel
		if a.mode == "" || now.Sub(a.seen) >= panelSilence {
			return aiwire.PanelResult{State: "unknown"}, nil
		}
		if a.mode == "inline" {
			a.reveal = true
			return aiwire.PanelResult{State: "revealing"}, nil
		}
		return aiwire.PanelResult{State: "already"}, nil
	}
	if s == nil || s.panel == nil || len(in.Key) != 64 || in.Serial == 0 {
		return denied, nil
	}
	a := s.panel
	key := hashOf(in.Key)
	if in.Step == "exchange" {
		if a.ticketHash == "" || a.ticketHash != hashOf(in.Ticket) || !a.expires.After(now) || p.touchedLocked(in.Session) || in.Mode != "fullscreen" && in.Mode != "inline" {
			return denied, nil
		}
		for _, other := range p.sessions {
			if other.panel != nil && other.panel.keyHash == key {
				return denied, nil
			}
		}
		if _, exists := p.keys[key]; exists {
			return denied, nil
		}
		a.ticketHash = ""
		a.keyHash = key
	} else if a.keyHash != key || in.Serial <= a.serial {
		return denied, nil
	}
	a.serial = in.Serial
	if in.Step == "exchange" || in.Step == "sync" {
		if in.Mode != "fullscreen" && in.Mode != "inline" {
			return denied, nil
		}
		if a.mode != in.Mode || now.Sub(a.seen) >= panelSilence {
			if a.cancel != nil {
				a.cancel()
				a.cancel = nil
				a.window = nil
			}
			delete(p.keys, key)
			s.stepLocked()
			if in.Mode == "fullscreen" {
				p.keys[key] = in.Session
			}
			a.mode = in.Mode
		}
		a.seen = now
		if a.reveal {
			a.reveal = false
			if a.mode == "inline" {
				return aiwire.PanelResult{State: "reveal"}, nil
			}
		}
		return aiwire.PanelResult{State: "ready"}, a
	}
	if a.mode != "fullscreen" || now.Sub(a.seen) >= panelSilence || p.keys[key] != in.Session {
		return denied, nil
	}
	if in.Step != "request" && in.Step != "events" {
		return denied, nil
	}
	return aiwire.PanelResult{State: "ready"}, a
}
