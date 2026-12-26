package server

// 会話が読み込んだ AI ごとの部品（プラグイン）の古さ: 動いている会話は、起動したときに読み込んだ部品を使い続ける。
// 話しかけのフックが、その AI の事情で、読み込んだ部品を今入っている物と比べ、古ければ talked に添える（pendingUpdate と installed）。
// 届くたびに置き換える（添えなければ古くない。起動し直したあとの会話のフックで消える）。
//
//	pendingUpdate: "reload" 会話の部品が自分で読み直せる分だけが古い。部品がターンの終わりに reload-due を訊き、読み直すと答えたら読み直す
//	pendingUpdate: "restart" 起動し直さないと入らない
//	installed: 今入っている物の印（同じ更新を 2 度数えないため。中身は AI の事情で、常駐は照らすだけ）
//
// 読み直すと答えるのは、同じ installed に 1 度だけ。読み直したのに、そのあとの話しかけが 2 度続けてまだ同じ installed で reload を言うなら
// （1 度目は、読み直しの最中に割り込んだ話しかけかもしれない）、比べ方が当たっていないので、もう読み直させず、起動し直しが要ると見る。起動し直しが要る間は、窓に pendingUpdate: "restart" を知らせる。
// AI には伝えない。知らせは窓の参加者のカードだけ。
// MCP の本体の入れ替わりは、MCP が呼び出しのたびに添え（aiwire.ExeReplacedHeader）、参加者の MCPExeReplaced が持つ（書き手が違うので ClientUpdate と分ける。join_calls.go）。窓には同じ pendingUpdate: "restart" で知らせる
//
//	POST /api/ai/reload-due {"sessionId"} そのセッションの部品が今読み直すか {"reload"}（AI のプログラムの部品がターンの終わりに訊く）

import (
	"fmt"
	"net/http"
	"os"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// 部品の古さの直し方（talked の pendingUpdate と、窓に知らせる pendingUpdate の値）
const (
	updateByReload  = "reload"
	updateByRestart = "restart"
)

// clientUpdate は、結んだ会話の AI ごとの部品が古いときの様子。Installed（今入っている物の印）が変われば作り直す
type clientUpdate struct {
	Fix       string `json:"fix"`                 // 直し方（updateByReload か updateByRestart）
	Installed string `json:"installed,omitempty"` // 一緒に届いた、今入っている物の印
	Reloaded  bool   `json:"reloaded,omitempty"`  // 部品に読み直すと答えた（同じ印には 1 度だけ答える）
	// StaleAfterReload は、読み直すと答えたあと、まだ自分で読み直せる分が古いと届いた数（2 で読み直しが効かないと見る。
	// 1 度目は、読み直しの最中に割り込んだ話しかけの古いフックかもしれない）
	StaleAfterReload int `json:"staleAfterReload,omitempty"`
}

// reloadFailsAt は、読み直したあとに古いと届いて、読み直しが効かないと見る数
const reloadFailsAt = 2

// pendingRestart は、起動し直さないと部品の更新が入らないか（自分で読み直せる分も、読み直して効かなければ起動し直しが要る。u が nil なら古くない）
func (u *clientUpdate) pendingRestart() bool {
	if u == nil {
		return false
	}
	return u.Fix == updateByRestart || u.Fix == updateByReload && u.StaleAfterReload >= reloadFailsAt
}

// NoteClientUpdate は、会話のセッション session に結んだ参加者の部品の古さを、フックが添えた fix（直し方。古くなければ空）と installed で置き換える
func (h *Hub) NoteClientUpdate(session, fix, installed string) error {
	id := h.joinedOfSession(session)
	if id == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	was := h.participantNotes[id]
	var next *clientUpdate
	if fix == updateByReload || fix == updateByRestart {
		u := clientUpdate{Installed: installed}
		if was.ClientUpdate != nil && was.ClientUpdate.Installed == installed {
			u = *was.ClientUpdate
		}
		u.Fix = fix
		if fix == updateByReload && u.Reloaded && u.StaleAfterReload < reloadFailsAt {
			u.StaleAfterReload++
			if u.StaleAfterReload == reloadFailsAt {
				fmt.Fprintf(os.Stderr, "%s the AI program of %s reloaded matomezu's plugin but still reports it old (%s); it now needs a restart\n", stamp(), id, installed)
			}
		}
		next = &u
	}
	if sameClientUpdate(was.ClientUpdate, next) {
		return nil
	}
	n := was
	n.ClientUpdate = next
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[id] = was
		return err
	}
	if next.pendingRestart() != was.ClientUpdate.pendingRestart() {
		h.announceLive(id)
	}
	return nil
}

// sameClientUpdate は、a と b が同じ様子か（どちらも nil なら同じ）
func sameClientUpdate(a, b *clientUpdate) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

// TakeReload は、会話のセッション session に結んだ参加者の部品が、今自分で読み直すか（自分で読み直せる分だけが古く、その installed にまだ答えていなければ。答えたら覚える）
func (h *Hub) TakeReload(session string) (bool, error) {
	id := h.joinedOfSession(session)
	if id == "" {
		return false, nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	was := h.participantNotes[id]
	if was.ClientUpdate == nil || was.ClientUpdate.Fix != updateByReload || was.ClientUpdate.Reloaded {
		return false, nil
	}
	u := *was.ClientUpdate
	u.Reloaded = true
	n := was
	n.ClientUpdate = &u
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[id] = was
		return false, err
	}
	return true, nil
}

// aiReloadDue は、AI のプログラムの部品がターンの終わりに訊く、そのセッションの部品が今読み直すか（{"reload"}。TakeReload）
func (o Options) aiReloadDue(w http.ResponseWriter, r *http.Request) {
	var req aiwire.SessionRequest
	if !readJSON(w, r, &req) {
		return
	}
	reload, err := o.Hub.TakeReload(req.SessionID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, aiwire.ReloadDue{Reload: reload})
}
