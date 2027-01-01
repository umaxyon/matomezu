package server

// 通知の送り手の引用符の外に、別のプラグインの文として添える。利用者の頼みの印は引き継がない。
import (
	"strings"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/internal/engine"
)

// instructionLines は、長いときに途中で切らず、全文を引く案内に替える。区切りも字数に含める
func instructionLines(parts []engine.NoticeInstruction, sep string, budget int) string {
	var full strings.Builder
	for _, p := range parts {
		full.WriteString(sep + pluginHostLine(p.Plugin, p.Text))
	}
	if utf8.RuneCountInString(full.String()) <= budget {
		return full.String()
	}
	return shortInstructions(parts, sep, budget)
}

func shortInstructions(parts []engine.NoticeInstruction, sep string, budget int) string {
	var short strings.Builder
	for _, p := range parts {
		short.WriteString(sep + pluginHostLine(p.Plugin, p.Short))
	}
	if utf8.RuneCountInString(short.String()) <= budget {
		return short.String()
	}
	return ""
}

// instructionsHeld は受け手が分かっているときの指示。参加後に名乗ったモデルがあればそちらで選ぶ
func (h *Hub) instructionsHeld(event string, p participantRecord) (parts []engine.NoticeInstruction, ok bool) {
	if p.Workroom == "" || h.engine == nil {
		return nil, true
	}
	model := h.participantNotes[p.ID].Model
	if model == "" {
		model = p.Model
	}
	err := h.unlessResting(restInstructions, func() (err error) {
		parts, err = h.engine.NoticeInstructions(event, p.Workroom, p.AI, model, hubSource{h})
		return err
	})
	return parts, err == nil
}

// noticeSuffixHeld はワークルームか参加者を送り先とする短い通知に続ける指示。h.mu を持って呼ぶ
func (h *Hub) noticeSuffixHeld(event, room, id string) string {
	if h.engine == nil {
		return ""
	}
	participants, err := h.participantsHeld()
	if err != nil {
		return ""
	}
	for _, p := range participants {
		if p.State == stateJoined && (id != "" && p.ID == id || room != "" && p.Workroom == room) {
			parts, _ := h.instructionsHeld(event, p)
			return instructionLines(parts, "\n", 9000)
		}
	}
	return ""
}

// instructedHeld は、知らせ it に、続ける指示を、今の送り先の参加者で選んで足した写し（待つ間に送り先やその指示が変わることがあるので、キューの it には足さず、渡す直前に呼ぶ。h.mu を持って呼ぶ）。
// 改行を受ける通り道は head と body、ほかは line を送る。どちらも送り手の本文を閉じたあと、印のない別の行に置く
func (h *Hub) instructedHeld(it wakeItem) wakeItem {
	if it.event == "" {
		return it
	}
	extra := h.shortMarkedHeld(h.noticeSuffixHeld(it.event, "", it.participant))
	it.line += extra
	if it.kind == wakeMessage {
		it.body += extra
	}
	return it
}
