package server

// 参加者の退室: 会話が終わった参加者を外す

import (
	"encoding/json"
	"fmt"
	"os"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/process"
)

// sessionEnded は、参加者 id が、セッションと同じだけ生きるプロセスを名乗っていて、そのプロセスが終わっているか（process.SpaceEnded。名乗っていない・確かめられないなら false で、退室させない側に倒す）
func (h *Hub) sessionEnded(id string) bool {
	h.mu.Lock()
	n := h.participantNotes[id]
	h.mu.Unlock()
	return sessionEndedNote(n)
}

// sessionEndedNote は、参加者の覚え n が名乗った、セッションと同じだけ生きるプロセスが終わっているか（sessionEnded）
func sessionEndedNote(n participantNote) bool {
	return n.SessionPid != "" && process.SpaceEnded(n.SessionPidSpace, process.Space(), n.SessionPid, process.Alive)
}

// leaveEnded は、セッションが終わった参加者 id を、利用者として退室させる（ワークルームは空室で残る。アクションは定義が役 runsWhenAIEnds で名乗る）。
// 起こす知らせのキューは、退室させたアクションのあとに片付ける（leavers.go の settleLeaversHeld）
func (h *Hub) leaveEnded(id string) error {
	return h.leave(id, "its session ended")
}

// leave は、参加者 id を、利用者として退室させる（なぜ退室させたかを why でログに残す）
func (h *Hub) leave(id, why string) error {
	ids, err := h.engine.EndActions()
	if err != nil {
		return err
	}
	if ids == nil {
		return nil
	}
	fmt.Fprintln(os.Stderr, "participant", id, "left:", why)
	p := performOne(ids.Leave, json.RawMessage("{}"), &engine.On{Record: id})
	p.ended = true
	done, err := h.Perform(p)
	if err != nil {
		return err
	}
	if !done.OK {
		return fmt.Errorf("participant %s could not leave: %s", id, done.Detail)
	}
	return nil
}

// ParticipantSweepEvery は、参加者を見回る間隔（SweepParticipants）
const ParticipantSweepEvery = 30 * time.Second

// SweepParticipants は、参加者を見回り、セッションが終わった要求中の参加者を利用者として外す（知らせずに消す。答えを待つしおりを残さない）
func (h *Hub) SweepParticipants() error {
	records, err := h.records()
	if err != nil {
		return err
	}
	for _, s := range records {
		if s.State == stateRequested && h.sessionEnded(s.ID) {
			if err := h.leaveEnded(s.ID); err != nil {
				return err
			}
		}
	}
	// 参加済みの参加者は外さず、会話が終わった（engine.WakeEnded）ことを窓に知らせる
	h.recheckWakes()
	return nil
}
