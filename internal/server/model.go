package server

// AI のフックから、会話のセッション id とモデルを受け取る。
// そのセッション id が結ばれた参加者の記録にモデルを書き、窓に知らせる。まだ誰にも結ばれていなければ、セッション id ごとにメモリで覚えておき、
// 結ばれたとき（join で MCP が運んだか、ターンの始まりの AI のフックが結んだか、AI のプログラムのプロセス id で結び直したか）に参加者の記録へ移す。
// host が添えてあれば、先に、同じAI のプログラムのプロセス id の参加者にそのセッション id を結び直す（talk_session.go の結び直しと同じ）。
//
// モデルと一緒に effort（high など）が分かる AI は、effort も添える。effort は参加者の記録と窓に知らせる様子だけに持つ（takeModel）。
//
//	POST /api/ai/model  {"sessionId", "model", "effort", "host", "hostSpace"}  {} を返す

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// heardModel は、誰にも結ばれていないセッションについて、フックが知らせたモデルと、知らせた時点
type heardModel struct {
	model  string
	effort string // 一緒に知らせた effort（知らせなければ空）
	at     time.Time
}

const (
	// heardModelsMax は、覚えておく、結ばれていないセッションのモデルの数の上限（超えたら古いものから捨てる）
	heardModelsMax = 64
	// heardModelKeep は、結ばれていないセッションのモデルを覚えておく長さ
	heardModelKeep = 24 * time.Hour
)

// takeModel は、記録のモデルを model にする。effort が nil（一緒に知らされていない）なら、モデルが変わったときに前のモデルの effort を消し、
// 同じモデルなら残す。nil でなければその値にする。モデルか effort が変わったかを返す
func (n *participantNote) takeModel(model string, effort *string) bool {
	before := *n
	if n.Model != model {
		n.Model, n.Effort = model, ""
	}
	if effort != nil {
		n.Effort = *effort
	}
	return n.Model != before.Model || n.Effort != before.Effort
}

// HeardModel は、セッション sessionID のモデルが model、その effort が effort（一緒に知らされていなければ nil）だと、時点 now にフックが知らせたことを受ける。
// sessionID が空なら何もしない。model が空なら、AI のプログラムのプロセス id での結び直しと、送り先エッジの移し（followHosts）だけを行う
func (h *Hub) HeardModel(sessionID, model string, effort *string, p aiProgram, now time.Time) error {
	if sessionID == "" {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	var reports []string
	defer func() {
		for _, id := range reports {
			h.recordModel(id, model)
		}
	}()
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := h.rebindByHost(records, sessionID, p)
	changed = h.followHosts(records, sessionID, p) || changed
	if model != "" {
		bound := false
		for id, n := range h.participantNotes {
			if n.SessionID != sessionID {
				continue
			}
			bound = true
			switched := n.Model != model
			if !n.takeModel(model, effort) {
				continue
			}
			if switched {
				for _, s := range records {
					if s.ID == id && s.accepted() {
						reports = append(reports, id)
						break
					}
				}
			}
			h.participantNotes[id] = n
			h.announceLive(id)
			changed = true
		}
		if !bound {
			h.rememberModel(sessionID, model, effort, now)
		}
	}
	if !changed {
		return nil
	}
	return h.putParticipantNotes()
}

// rememberModel は、誰にも結ばれていないセッション sessionID のモデルと effort を覚える。古くなったものを捨て、上限を超えたら知らせた時点の古いものから捨てる（h.mu を持って呼ぶ）
func (h *Hub) rememberModel(sessionID, model string, effort *string, now time.Time) {
	m := heardModel{model: model, at: now}
	if effort != nil {
		m.effort = *effort
	}
	h.heardModels.forgetIf(func(_ string, m heardModel) bool { return now.Sub(m.at) > heardModelKeep })
	h.heardModels.keep(sessionID, m, heardModelsMax)
}

// aiModel は、AI のフックが知らせたセッションのモデルを受ける（{"sessionId", "model", "effort", "host", "hostSpace"}）
func (o Options) aiModel(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SessionID string  `json:"sessionId"`
		Model     string  `json:"model"`
		Effort    *string `json:"effort"` // モデルと一緒に分かる AI だけが添える（空は effort の無いモデル）
		Host      string  `json:"host"`
		HostSpace string  `json:"hostSpace"` // host が通じるプロセス id の範囲の印
	}
	if !readJSON(w, r, &req) {
		return
	}
	p := aiProgram{req.Host, req.HostSpace}
	o.Hub.NoteLaterSession(req.SessionID, p)
	if err := o.Hub.HeardModel(req.SessionID, req.Model, req.Effort, p, time.Now()); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{})
}

// recordModel は、フックか MCP が知らせたモデルを参加者に書き、履歴を持つプラグインに伝える。
// セッションに結ばれる前に届いた名前は、参加を伝えるときに拾う。h.mu を放してから行う。
func (h *Hub) recordModel(id, model string) {
	if model == "" {
		return
	}
	ids, err := h.engine.JoinActions()
	if err != nil || ids == nil || ids.Model == "" {
		return
	}
	args, err := json.Marshal(map[string]string{"model": model})
	if err != nil {
		return
	}
	done, err := h.Perform(performOne(ids.Model, args, &engine.On{Record: id}))
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not record model:", err)
	} else if !done.OK && done.Reason != "no-record" {
		fmt.Fprintln(os.Stderr, "could not record model:", done.Reason, done.Detail)
	}
}
