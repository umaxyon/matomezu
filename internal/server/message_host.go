package server

// 常駐メッセージ: フォローステップなどが返した常駐からの知らせを、送り先の参加者の起こす知らせにする。AI 間メッセージの決まりは message.go

import (
	"math"
	"slices"
	"strings"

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
// asUser なら利用者の頼みの印を付ける。Briefing に続ける指示は含まない）
func (h *Hub) hostMessageLineHeld(m engine.HostMessage, asUser bool) string {
	text, missing := m.Text, ""
	if m.Briefing != "" {
		b, ok := h.joinedBriefingHeld(m.Workroom, math.MaxInt32, m.Briefing)
		if b != "" {
			text += "\n" + b
		}
		if !ok {
			missing = "\n" + hostLine(briefingMissing) // matomezu の文なので、プラグインの行（利用者の頼みの印が付くことがある）に入れない
		}
	}
	line := pluginHostLine(m.Plugin, text)
	if asUser {
		line = pluginRequestLine(m.Plugin, text)
	}
	return line + missing
}

// deliverHost は、常駐メッセージ e を送り先の参加者のキューに入れる（h.mu を持って呼ぶ。書き込みのあとに呼ぶ）
func (h *Hub) deliverHost(e hostEnvelope) {
	past, m := h.replaceHostHeld(e.participant, e.message)
	line := h.hostMessageLineHeld(m, e.asUser)
	if past != "" {
		line = pluginHostLine(m.Plugin, past) + "\n" + line
	}
	h.enqueueWake(wakeItem{participant: e.participant, kind: wakeHost, line: line, event: string(m.Briefing), ifReplaced: ifReplaced{Plugin: m.Plugin, IfReplaced: m.IfReplaced}})
}

// ifReplaced は、常駐メッセージの後の 1 通が代わったときに残す物と、書いたプラグイン Plugin
type ifReplaced struct {
	Plugin string `json:"plugin"`
	engine.IfReplaced
}

// replacedBy は、キューの知らせ it が、常駐メッセージ m に代わられる前の 1 通か
func (it wakeItem) replacedBy(m engine.HostMessage) bool {
	return m.IfReplaced.Text != "" && it.ifReplaced.Text != "" && !it.superseded &&
		it.ifReplaced.Plugin == m.Plugin && it.ifReplaced.About == m.IfReplaced.About
}

// replaceHostHeld は、参加者 id へ渡す常駐メッセージ m が代わる、キューの前の 1 通を外し、残す文 past（無ければ空）と、past を IfReplaced の前に足した m を返す（h.mu を持って呼ぶ）。
// past は m の本文に混ぜず、印の無い別の行で渡す（過ぎた事の文は、m に利用者の頼みの印が付いても、利用者の頼みではない）。
// 渡している途中の物（通り道に貸した・呼び出しの結果に載せて確かめている）は、渡せずに戻ったら捨てるよう印を付ける。渡せたかがまだ分からないので、残す文はそれからも取る
func (h *Hub) replaceHostHeld(id string, m engine.HostMessage) (past string, _ engine.HostMessage) {
	if m.IfReplaced.Text == "" {
		return "", m
	}
	var kept []wakeItem
	var texts []string
	for _, it := range h.wakeQueue[id] {
		if !it.replacedBy(m) {
			kept = append(kept, it)
			continue
		}
		texts = append(texts, it.ifReplaced.Text)
		if it.passing() {
			it.superseded = true
			kept = append(kept, it)
		}
	}
	if len(texts) == 0 {
		return "", m
	}
	h.putWakesLocked(id, kept)
	past = strings.Join(texts, " ")
	m.IfReplaced.Text = past + " " + m.IfReplaced.Text
	return past, m
}

// ownHostNoticeHeld は、行った AI のワークルームに宛てた常駐メッセージ（キューには入れない）を、起こす知らせと同じ行にして、結果の知らせ notice に足す（h.mu を持って呼ぶ。書き込みのあとに呼ぶ）。
// この結果は、サブエージェントが受けたり、AI に渡らなかったりしても渡し直さないので、これが代わる前の 1 通が行った参加者 self のキューに残っていれば、
// キューにも入れて代わらせる（合わなくなった前の 1 通が、あとから届かないように。同じ知らせが 2 度届くことがある）
func (h *Hub) ownHostNoticeHeld(messages []engine.HostMessage, actor *engine.Actor, self, notice string) string {
	if actor == nil || actor.Kind != "ai" || actor.Workroom == "" {
		return notice
	}
	for _, m := range messages {
		if m.Workroom != actor.Workroom {
			continue
		}
		line := h.hostMessageLineHeld(m, false)
		if m.Briefing != "" {
			line += h.noticeSuffixHeld(string(m.Briefing), m.Workroom, "")
		}
		notice = addNoticeLine(notice, line)
		if slices.ContainsFunc(h.wakeQueue[self], func(it wakeItem) bool { return it.replacedBy(m) }) {
			h.deliverHost(hostEnvelope{participant: self, message: m})
		}
	}
	return notice
}

// addNoticeLine は、結果の知らせ notice に知らせの行 line を、改行で分けて足す（知らせの頭をいつも行の頭に置き、AI が別の知らせと見分けられるように）
func addNoticeLine(notice, line string) string {
	if notice == "" {
		return line
	}
	return notice + "\n" + line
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
