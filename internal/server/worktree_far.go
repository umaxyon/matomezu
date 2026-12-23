package server

// 同機ホストとの worktree 重複通知: 参加者が、Windows のドライブの上の worktree（環境をまたぐ値 Cross のある物）を編集したら、
// 同機ホスト（hello の機の印が同じ、ペアリングしたホスト）にだけ、その値に居る参加者のワークルームを問い、編集した AI に知らせる。
// 相手のホストの、居るだけの AI には知らせない。問われた側は、同機ホストにだけ答える（機の印が無い・違う相手には空で答える）
//
//	POST /peer/v1/worktree {"cross"}  {"rooms": [{"name", "branch"}]}

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

// worktreeFarWait は、同機ホストに問うのを待つ上限（編集のフックの中で待つので短く。届かなければ知らせない）
const worktreeFarWait = 800 * time.Millisecond

// worktreeFarBodyMax は、問いの答えの上限
const worktreeFarBodyMax = 64 << 10

// worktreeFar は、worktree 重複通知を送った、このホストの参加者 participant と、同機ホスト host のワークルーム room の組
type worktreeFar struct{ participant, host, room string }

// farRoom は、同機ホストが答えた、その worktree に居る参加者のワークルーム（name）と、フックが読んだブランチ（読めなければ無い）
type farRoom struct {
	Name   string `json:"name"`
	Branch string `json:"branch,omitempty"`
}

// peerWorktreePost は、同機ホストが、環境をまたぐ worktree の値 cross に居る、このホストの生きている参加者のワークルームを問う口
func (h *Hub) peerWorktreePost(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Cross string `json:"cross"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req) != nil {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}
	from, _ := peer.RequestHost(r)
	rooms := []farRoom{}
	if req.Cross != "" && h.sameMachinePeer(from) {
		got, err := h.worktreeRoomsAt(req.Cross, time.Now())
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		rooms = got
	}
	writeJSON(w, map[string]any{"rooms": rooms})
}

// sameMachinePeer は、ペアリングしたホスト hostID が同機ホストか（最後に聞いた hello の機の印で）
func (h *Hub) sameMachinePeer(hostID string) bool {
	e := h.entrance.Load()
	if e == nil || hostID == "" {
		return false
	}
	e.peers.mu.Lock()
	defer e.peers.mu.Unlock()
	l := e.peers.live[hostID]
	return l != nil && l.sameMachine
}

// worktreeRoomsAt は、環境をまたぐ worktree の値 cross に居る、このホストの生きている参加者のワークルーム（名前の順）
func (h *Hub) worktreeRoomsAt(cross string, now time.Time) ([]farRoom, error) {
	records, err := h.records()
	if err != nil {
		return nil, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	rooms := []farRoom{}
	for room, id := range h.occupants(records) {
		if at, ok := h.worktreeAt[id]; !ok || at.Cross != cross {
			continue
		}
		alive, err := h.aliveLocked(id, now)
		if err != nil {
			return nil, err
		}
		if name := h.roomNameHeld(room); alive && name != "" {
			rooms = append(rooms, farRoom{Name: name, Branch: h.participantNotes[id].Branch})
		}
	}
	slices.SortFunc(rooms, func(a, b farRoom) int { return strings.Compare(a.Name, b.Name) })
	return rooms, nil
}

// farWorktreeRooms は、同機ホストのうちつながっている物ごとに、環境をまたぐ worktree の値 cross に居る参加者のワークルームを問う
// （ホストの id → ホストエイリアスと答え。届かない・答えない相手は無い）。h.mu を持たずに呼ぶ
func (h *Hub) farWorktreeRooms(cross string) map[string]farAnswer {
	e := h.entrance.Load()
	if e == nil || cross == "" || e.config.Machine == "" {
		return nil
	}
	ps := e.peers
	ps.mu.Lock()
	labels := ps.labelsLocked()
	var targets []string
	for id, l := range ps.live {
		if l.sameMachine && l.State == PeerConnected {
			targets = append(targets, id)
		}
	}
	ps.mu.Unlock()
	out := map[string]farAnswer{}
	ctx, cancel := context.WithTimeout(context.Background(), worktreeFarWait)
	defer cancel()
	body := mustJSON(map[string]string{"cross": cross})
	for _, id := range targets {
		c, base, ok := h.peerTarget(e, id)
		if !ok {
			continue
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+peer.WorktreePath, bytes.NewReader(body))
		if err != nil {
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := c.Do(req)
		if err != nil {
			continue
		}
		b, _ := io.ReadAll(io.LimitReader(resp.Body, worktreeFarBodyMax))
		resp.Body.Close()
		var got struct {
			Rooms []farRoom `json:"rooms"`
		}
		if resp.StatusCode != http.StatusOK || json.Unmarshal(b, &got) != nil || len(got.Rooms) == 0 {
			continue
		}
		out[id] = farAnswer{label: labels[id], rooms: got.Rooms}
	}
	return out
}

// farAnswer は、同機ホスト 1 つの答え: そのホストエイリアスと、居る参加者のワークルーム
type farAnswer struct {
	label string
	rooms []farRoom
}

// worktreeFarLinesLocked は、参加者 editor が worktree を編集したとき、同機ホストの答え far の、まだ知らせていないワークルームとの組ごとに、
// editor に渡す行を答える（相手のホストの AI には送らない。h.mu を持って呼ぶ）
func (h *Hub) worktreeFarLinesLocked(editor string, far map[string]farAnswer, subagent bool) (string, error) {
	editorRoom := h.actorOfParticipantHeld(editor).Workroom
	if editorRoom == "" {
		return "", nil
	}
	hosts := make([]string, 0, len(far))
	for id := range far {
		hosts = append(hosts, id)
	}
	slices.Sort(hosts)
	var lines string
	for _, host := range hosts {
		a := far[host]
		for _, room := range a.rooms {
			key := worktreeFar{editor, host, room.Name}
			if h.worktreeFarTold[key] {
				continue
			}
			notices, err := h.engine.WorktreeNudge(
				engine.WorktreeSide{Workroom: editorRoom, Name: h.roomNameHeld(editorRoom), Branch: h.participantNotes[editor].Branch},
				engine.WorktreeSide{Name: room.Name, Host: a.label, Branch: room.Branch},
				hubSource{h},
			)
			if err != nil {
				return lines, err
			}
			if notices.Editor == "" {
				continue // 守りで止めた組は知らせ済みにしない
			}
			if h.worktreeFarTold == nil {
				h.worktreeFarTold = map[worktreeFar]bool{}
			}
			h.worktreeFarTold[key] = true
			if lines != "" {
				lines += "\n"
			}
			lines += h.editorLineLocked(editor, notices, subagent)
		}
	}
	return lines, nil
}

// heardFarWorktreeEdit は、セッション sessionID の参加者が、環境をまたぐ値のある worktree edit を編集したとき、同機ホストに問い、編集した AI に渡す行を答える
func (h *Hub) heardFarWorktreeEdit(sessionID string, p aiProgram, edit aiwire.Worktree, subagent bool) (string, error) {
	if edit.Cross == "" {
		return "", nil
	}
	far := h.farWorktreeRooms(edit.Cross)
	if len(far) == 0 {
		return "", nil
	}
	var notice string
	var err error
	herr := h.heardHook(sessionID, p, func(_ []participantRecord, ids []string) bool {
		for _, id := range ids {
			line, e := h.worktreeFarLinesLocked(id, far, subagent)
			if e != nil {
				err = e
			}
			if line != "" {
				if notice != "" {
					notice += "\n"
				}
				notice += line
			}
		}
		return false
	})
	if herr != nil {
		return "", herr
	}
	return notice, err
}
