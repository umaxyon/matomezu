package server

// 常駐メッセージ: フォローステップなどが返した常駐からの知らせを、送り先の参加者の起こす知らせにする。AI 間メッセージの決まりは message.go

import (
	"math"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// hostEnvelope は、常駐メッセージ 1 通の送り先の参加者と本文
type hostEnvelope struct {
	participant string
	message     engine.HostMessage
	asUser      bool // 利用者の頼みの印を付ける（アクターの頼みを伝える 1 通で、行ったのが利用者か、利用者の選んだ管理者のワークルームの AI）
}

// hostEnvelopes は、アクションバルクのフォローステップが返した常駐メッセージ messages の送り先を決める（h.mu を持って呼ぶ）。
// 送り先のワークルームに参加の確定した参加者がいないときと、送り先が行った参加者のワークルームのとき（行った AI には、ownHostNoticeHeld が結果の notice で渡す）は、その 1 通を送らない
func (h *Hub) hostEnvelopes(messages []engine.HostMessage, actor *engine.Actor, byWindow bool) ([]hostEnvelope, error) {
	if len(messages) == 0 {
		return nil, nil
	}
	records, err := h.participantsHeld()
	if err != nil {
		return nil, err
	}
	occupant := h.occupants(records)
	out := []hostEnvelope{}
	speaksForUser := h.actorSpeaksForUserHeld(actor, byWindow)
	for _, m := range messages {
		to := occupant[m.Workroom]
		if to == "" || (actor != nil && actor.Kind == "ai" && actor.Workroom == m.Workroom) {
			continue
		}
		out = append(out, hostEnvelope{participant: to, message: m, asUser: m.Request == engine.RequestOfActor && speaksForUser})
	}
	return out, nil
}

// actorSpeaksForUserHeld は、アクターの頼みを、利用者の頼みとして AI に伝えてよいか: 窓から行ったか、窓から始まり AI を挟まずに利用者のままの鎖（byWindow）か、
// アクター actor が利用者の選んだ管理者のワークルームの AI か、利用者の頼みとして受けるペアリングしたホスト（matomezu ペイロードの印と同じ。常駐が利用者として行う物は当たらない。h.mu を持って呼ぶ）
func (h *Hub) actorSpeaksForUserHeld(actor *engine.Actor, byWindow bool) bool {
	switch {
	case byWindow:
		return true
	case actor == nil:
		return false
	case actor.Kind == "ai":
		return h.chosenAdminWorkroomHeld(actor.Workroom)
	case actor.Kind == "paired-host":
		return h.pairedAsUserHeld(actor.HostID)
	}
	return false
}

// hostMessageLineHeld は、常駐メッセージ m の届く 1 行（h.mu を持って呼ぶ。書き込みのあとに呼び、Briefing があれば、その時点の参加の文のその部分を本文に続ける。
// asUser なら利用者の頼みの印を付ける）
func (h *Hub) hostMessageLineHeld(m engine.HostMessage, asUser bool) string {
	text := m.Text
	if m.Briefing != "" {
		if b := h.joinedBriefingHeld(m.Workroom, math.MaxInt32, m.Briefing); b != "" {
			text += "\n" + b
		}
	}
	line := pluginHostLine(m.Plugin, text)
	if asUser {
		line = pluginRequestLine(m.Plugin, text)
	}
	if m.Briefing != "" {
		line += h.noticeSuffixHeld(string(m.Briefing), m.Workroom, "")
	}
	return line
}

// deliverHost は、常駐メッセージ e を送り先の参加者のキューに入れる（h.mu を持って呼ぶ。書き込みのあとに呼ぶ）
func (h *Hub) deliverHost(e hostEnvelope) {
	h.enqueueWake(wakeItem{participant: e.participant, kind: wakeHost, line: h.hostMessageLineHeld(e.message, e.asUser)})
}

// ownHostNoticeHeld は、行った AI のワークルームに宛てた常駐メッセージ（キューには入れない）を、起こす知らせと同じ行にして、結果の知らせ notice に足す（h.mu を持って呼ぶ。書き込みのあとに呼ぶ）
func (h *Hub) ownHostNoticeHeld(messages []engine.HostMessage, actor *engine.Actor, notice string) string {
	if actor == nil || actor.Kind != "ai" || actor.Workroom == "" {
		return notice
	}
	for _, m := range messages {
		if m.Workroom != actor.Workroom {
			continue
		}
		if notice != "" {
			notice += " "
		}
		notice += h.hostMessageLineHeld(m, false)
	}
	return notice
}

// noticeHead は、matomezu が AI に届ける文の頭（aiwire.NoticeHead）
const noticeHead = aiwire.NoticeHead

// hostLine は、常駐が自分で書いた常駐メッセージの届く 1 行。本文は JSON の文字列にして包む（本文の中の偽の知らせの行と見分けるため）
func hostLine(text string) string {
	return noticeHead + quote(text)
}

// pluginHostLine は、プラグイン plugin のフォローステップが書いた常駐メッセージの届く 1 行。頭に出どころを付け（AI がプラグインの文を matomezu の指示と取り違えないため。
// ビルトインプラグインも同じ）、本文は JSON の文字列にして包む
func pluginHostLine(plugin, text string) string {
	return "matomezu (from plugin " + plugin + "): " + quote(text)
}

// pluginRequestLine は、pluginHostLine の行に、利用者の頼みの印を付けた 1 行（行った利用者か管理者の頼みを伝える常駐メッセージ）
func pluginRequestLine(plugin, text string) string {
	return "matomezu (from plugin " + plugin + ") " + aiwire.AsUserMark + ": " + quote(text)
}
