package server

// 参加の知らせ: 参加の要求が受け入れられた・断られた・キャンセルされたことを、起こす知らせで AI に伝える。知らせの決まりは watch.go

import (
	"encoding/json"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
)

// noticeLine は、参加の知らせの文を 1 行にする（改行はつぶし、長ければ切る）
func noticeLine(text string) string {
	line := strings.Join(strings.Fields(text), " ")
	if r := []rune(line); len(r) > wakeLineMax {
		line = string(r[:wakeLineMax])
	}
	return line
}

// requestedParticipants は、要求中の参加者の id の集まり（h.mu を持って呼ぶ）
func (h *Hub) requestedParticipants() map[string]bool {
	out := map[string]bool{}
	for _, body := range h.recordsOfRole("participants") {
		var r participantRecord
		if json.Unmarshal(body, &r) == nil && r.State == stateRequested {
			out[r.ID] = true
		}
	}
	return out
}

// cancelledText は、利用者が参加の要求をキャンセルしたと、AI の次の呼び出しの返事で伝える文
const cancelledText = "The user cancelled your request to join matomezu. Tell the user; you may ask again when the user asks."

// cancelledIn は、バルク actions のうち、要求をキャンセルとして終えるアクション（アクションの定義が cancelsJoinRequest で名乗る物）の宛先の参加者の id（h.mu を持って呼ぶ）
func (h *Hub) cancelledIn(actions []engine.BulkAction) map[string]bool {
	ids, err := h.engine.JoinActions()
	if err != nil || ids == nil || ids.Cancel == "" {
		return nil
	}
	out := map[string]bool{}
	for _, a := range actions {
		if a.Action == ids.Cancel && a.On != nil && a.On.Record != "" {
			out[a.On.Record] = true
		}
	}
	return out
}

// wakeOnParticipants は、窓のアクションの前に要求中だった参加者か、入り直しの link の join で受け入れた参加者（joinByPass） before のうち、受け入れられた・断られた・キャンセルされた（cancelled）参加者に知らせる（h.mu を持って呼ぶ）
func (h *Hub) wakeOnParticipants(before, cancelled map[string]bool) {
	if len(before) == 0 {
		return
	}
	now := map[string]participantRecord{}
	for _, body := range h.recordsOfRole("participants") {
		var r participantRecord
		if json.Unmarshal(body, &r) == nil {
			now[r.ID] = r
		}
	}
	rooms := map[string]string{}
	for _, body := range h.recordsOfRole("workrooms") {
		var r workroomRecord
		if json.Unmarshal(body, &r) == nil {
			rooms[r.ID] = r.Name
		}
	}
	for id := range before {
		s, ok := now[id]
		switch {
		case !ok && cancelled[id]:
			h.enqueueWake(cancelledWake(id))
		case !ok:
			h.enqueueWake(declinedWake(id))
		case s.State == stateJoined:
			// 「参加しました」は、このターンの始まりのフック（talked）か、その参加者の次の呼び出しの返事の、先に来た方が 1 度だけ添える
			// （伝えたと印を付けるので二重にならない。どちらが先かは AI のプログラムによるので、文は両方を言う）
			h.enqueueWake(joinedWake(id, rooms[s.Workroom]))
		}
	}
}

// joinedWake は、参加者 id に、名前 room のワークルームに参加したと知らせる起こす知らせ
func joinedWake(id, room string) wakeItem {
	return wakeItem{participant: id, kind: wakeAccepted, line: noticeLine(noticeHead + "joined as " + room)}
}

// declinedWake は、参加者 id に、参加の要求が断られたと知らせる起こす知らせ
func declinedWake(id string) wakeItem {
	return wakeItem{participant: id, kind: wakeDeclined, line: noticeLine(noticeHead + "join declined")}
}

// cancelledWake は、参加者 id に、参加の要求がキャンセルされたと知らせる起こす知らせ
func cancelledWake(id string) wakeItem {
	return wakeItem{participant: id, kind: wakeCancelled, line: noticeLine(noticeHead + "join cancelled")}
}
