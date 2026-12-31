package server

// worktree 重複通知: 参加者が、ほかの参加者の居る Git の worktree を編集したとき（編集の前のフックか、編集のすぐあとのフックが知らせる）、
// 編集した AI にはフックへの答えで（サブエージェントが編集したら、答えはサブエージェントに渡るので、親の会話にも次の呼び出しの結果で）、居る AI には起こさずに次の呼び出しの結果で、相手と確かめるよう知らせる（文と、止めるかは base が決める）。
// 居る所は、ターンの終わりと編集のフックが、AI のプログラムが動くディレクトリから読んだ worktree の値。
// 同じ環境（プロセス id の範囲の印が同じ）の参加者どうしは Local を、違う環境どうしは Cross を比べる。
// 組ごとに 1 度だけ知らせる覚えは、常駐だけが持つ記録（起動し直すと消える）。同機ホストの参加者との組は worktree_far.go

import (
	"cmp"
	"fmt"
	"os"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"net/http"
	"time"
)

// aiWorktreeEdit は、AI の側の部品が知らせた編集先の worktree を受け、編集した AI に渡す文を答える（POST /api/ai/worktree-edit）
func (o Options) aiWorktreeEdit(w http.ResponseWriter, r *http.Request) {
	var req aiwire.WorktreeEdit
	if !readJSON(w, r, &req) {
		return
	}
	if req.Edit.Local == "" {
		http.Error(w, "edit has no local", http.StatusBadRequest)
		return
	}
	p := aiProgram{req.Host, req.HostSpace}
	o.Hub.NoteLaterSession(req.SessionID, p)
	notice, err := o.Hub.HeardWorktreeEdit(req.SessionID, p, req.At, req.Edit, req.Subagent != "", time.Now())
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	out := aiwire.WorktreeNotice{Notice: notice}
	writeJSON(w, out)
}

// worktreeValue は、フックが読んだ worktree の値と、読んだフックの環境（プロセス id の範囲の印。hub.go の覚えの型）
type worktreeValue struct {
	aiwire.Worktree
	space string
}

// worktreePair は、worktree 重複通知を送った参加者の組（どちらが編集したかを問わず、id の小さいほうを a にする）
type worktreePair struct{ a, b string }

func pairOf(x, y string) worktreePair {
	if x > y {
		x, y = y, x
	}
	return worktreePair{x, y}
}

// sameWorktree は、a と b が同じ worktree か（範囲の印が同じなら Local を、違えば Cross を比べる。分からなければ違う）
func sameWorktree(a, b worktreeValue) bool {
	if a.space == b.space {
		return a.Local != "" && a.Local == b.Local
	}
	return a.Cross != "" && a.Cross == b.Cross
}

// HeardWorktreeAt は、セッション sessionID のフックが読んだ、AI のプログラムが動くディレクトリの worktree の値 w を、結ばれた参加者の居る所として覚える
func (h *Hub) HeardWorktreeAt(sessionID string, p aiProgram, w aiwire.Worktree) error {
	return h.heardHook(sessionID, p, func(_ []participantRecord, ids []string) bool {
		for _, id := range ids {
			h.setWorktreeAtLocked(id, w, p)
		}
		return false
	})
}

// HeardWorktreeEdit は、セッション sessionID のフックが知らせた編集先の worktree の値 edit（at は、読めたら AI のプログラムが動くディレクトリの値）を受け、
// 結ばれた参加者が、ほかの生きている参加者の居る worktree を編集したなら、組ごとに 1 度、相手には起こさずに知らせ、編集した AI に渡す文を答える（無ければ空）
func (h *Hub) HeardWorktreeEdit(sessionID string, p aiProgram, at *aiwire.Worktree, edit aiwire.Worktree, subagent bool, now time.Time) (string, error) {
	var notice string
	bound := false
	herr := h.heardHook(sessionID, p, func(records []participantRecord, ids []string) bool {
		bound = len(ids) > 0
		occupant := h.occupants(records)
		h.pruneWorktreesLocked(occupant)
		for _, id := range ids {
			// サブエージェントは、親の会話と別の worktree で動くことがある
			if at != nil && !subagent {
				h.setWorktreeAtLocked(id, *at, p)
			}
			if line := h.worktreeNudgeLocked(id, h.worktreeValueLocked(id, edit, p), subagent, occupant, now); line != "" {
				notice = addNoticeLine(notice, line)
			}
		}
		return false
	})
	if herr != nil {
		return "", herr
	}
	if !bound {
		return notice, nil
	}
	// 同機ホストに問えなくても、同じホストの組の文は渡す（その組はもう知らせ済みにした）
	far, ferr := h.heardFarWorktreeEdit(sessionID, p, edit, subagent)
	if ferr != nil {
		fmt.Fprintln(os.Stderr, "worktree: could not tell about the same-machine hosts:", ferr)
	}
	if far != "" {
		notice = addNoticeLine(notice, far)
	}
	return notice, nil
}

// worktreeNudgeLocked は、参加者 editor が worktree edit を編集したとき、そこに居るほかの生きている参加者（occupant はワークルームの id → 居る参加者の id）との組に、
// まだ知らせていなければ知らせる。editor に渡す行を答える（h.mu を持って呼ぶ）
func (h *Hub) worktreeNudgeLocked(editor string, edit worktreeValue, subagent bool, occupant map[string]string, now time.Time) string {
	editorRoom := h.actorOfParticipantHeld(editor).Workroom
	if editorRoom == "" {
		return ""
	}
	var lines string
	for room, other := range occupant {
		if other == editor || h.worktreeTold[pairOf(editor, other)] {
			continue
		}
		at, ok := h.worktreeAt[other]
		if !ok || !sameWorktree(edit, at) {
			continue
		}
		alive, err := h.aliveLocked(other, now)
		if err != nil {
			fmt.Fprintf(os.Stderr, "%s could not tell whether %s is alive: %v\n", stamp(), other, err)
			continue
		}
		if !alive {
			continue
		}
		notices, err := h.readWorktreeNudgeLocked(
			engine.WorktreeSide{Workroom: editorRoom, Name: h.roomNameHeld(editorRoom), Branch: h.participantNotes[editor].Branch},
			engine.WorktreeSide{Workroom: room, Name: h.roomNameHeld(room), Branch: h.participantNotes[other].Branch},
		)
		if err != nil {
			return lines // 知らせ済みにした組の文は渡す。ほかの組は、次の編集で
		}
		if notices.Editor == "" && notices.Other == "" {
			// 守りで止めた組は知らせ済みにしない（守りを入れ直したあとの編集で知らせる）
			continue
		}
		if h.worktreeTold == nil {
			h.worktreeTold = map[worktreePair]bool{}
		}
		h.worktreeTold[pairOf(editor, other)] = true
		if notices.Other != "" {
			h.enqueueWake(wakeItem{participant: other, kind: wakeHost, line: pluginHostLine(notices.Plugin, notices.Other), replyOnly: true})
		}
		if notices.Editor != "" {
			if lines != "" {
				lines += "\n"
			}
			lines += h.editorLineLocked(editor, notices, subagent)
		}
	}
	return lines
}

// readWorktreeNudgeLocked は、worktree を編集した editor と、そこに居る other へ送る文を読む（休みの間は読まずに err。h.mu を持って呼ぶ）
func (h *Hub) readWorktreeNudgeLocked(editor, other engine.WorktreeSide) (notices engine.WorktreeNotices, err error) {
	err = h.unlessResting(restWorktree, func() (err error) {
		notices, err = h.engine.WorktreeNudge(editor, other, hubSource{h})
		return err
	})
	return notices, err
}

// editorLineLocked は、編集した側 editor に渡す行を答える。編集したのがサブエージェントなら、答える行はサブエージェントに渡るので、
// 親の会話には、次の呼び出しの結果で別の文を渡すよう積む（h.mu を持って呼ぶ）
func (h *Hub) editorLineLocked(editor string, notices engine.WorktreeNotices, subagent bool) string {
	if subagent {
		h.enqueueWake(wakeItem{participant: editor, kind: wakeHost, line: pluginHostLine(notices.Plugin, notices.Conversation), replyOnly: true})
	}
	return pluginHostLine(notices.Plugin, notices.Editor)
}

// worktreeValueLocked は、参加者 id のセッションのフックが、AI のプログラム p から読んだ値 w を、読んだ環境と組にする（h.mu を持って呼ぶ）。
// 環境は、フックが伝えた p の印。フックが伝えなければ、MCP がセッションのプロセスと一緒に名乗った印
func (h *Hub) worktreeValueLocked(id string, w aiwire.Worktree, p aiProgram) worktreeValue {
	return worktreeValue{w, cmp.Or(p.Space, h.participantNotes[id].SessionPidSpace)}
}

// setWorktreeAtLocked は、参加者 id の居る所を、AI のプログラム p のフックが読んだ w にする（h.mu を持って呼ぶ）
func (h *Hub) setWorktreeAtLocked(id string, w aiwire.Worktree, p aiProgram) {
	if h.worktreeAt == nil {
		h.worktreeAt = map[string]worktreeValue{}
	}
	h.worktreeAt[id] = h.worktreeValueLocked(id, w, p)
}

// pruneWorktreesLocked は、ワークルームに居なくなった参加者（occupant に無い）の居る所と、その参加者を含む組の覚えを捨てる（h.mu を持って呼ぶ）
func (h *Hub) pruneWorktreesLocked(occupant map[string]string) {
	in := map[string]bool{}
	for _, p := range occupant {
		in[p] = true
	}
	for p := range h.worktreeAt {
		if !in[p] {
			delete(h.worktreeAt, p)
		}
	}
	for pair := range h.worktreeTold {
		if !in[pair.a] || !in[pair.b] {
			delete(h.worktreeTold, pair)
		}
	}
	for far := range h.worktreeFarTold {
		if !in[far.participant] {
			delete(h.worktreeFarTold, far)
		}
	}
}
