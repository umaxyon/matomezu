package server

// 通知の送り手の引用符の外に、別のプラグインの文として添える。利用者の頼みの印は引き継がない。
import (
	"fmt"
	"os"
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
func (h *Hub) instructionsHeld(event string, p participantRecord) []engine.NoticeInstruction {
	if p.Workroom == "" || h.engine == nil {
		return nil
	}
	model := h.participantNotes[p.ID].Model
	if model == "" {
		model = p.Model
	}
	parts, err := h.engine.NoticeInstructions(event, p.Workroom, p.AI, model, hubSource{h})
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not read instructions for", p.Workroom, ":", err)
		return nil
	}
	return parts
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
			return instructionLines(h.instructionsHeld(event, p), "\n", 9000)
		}
	}
	return ""
}

// 改行を受ける通り道は head と body、ほかは line を送る。どちらも送り手の本文を閉じたあと、印のない別の行に置く
func (h *Hub) withMessageInstructions(it *wakeItem) {
	extra := h.noticeSuffixHeld("message", "", it.participant)
	it.line += extra
	it.body += extra
}
