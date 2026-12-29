package server

// 送り先の無いアノテーション: ワークルームを消すと、そのワークルームを送り先に持つアノテーション（種類の recipient）は同じ書き込みで消える（core/mediator/bound-workroom.ts）。
// 種類を足したプラグインを無効にしていた間にワークルームが消えると、その種類の物は残るので、種類が機能台帳に戻ったとき（立つとき・プラグインを組み直したとき）に常駐が消す

import (
	"encoding/json"
	"maps"
	"slices"
)

// dropStrayRecipients は、送り先のワークルームが無いアノテーションを、どのページとレコードからも消して知らせる（今の定義と違う版で書いて使わないワークルームは、在るとする。ワークルームの種類が無ければ何もしない。h.mu を持って呼ぶ）
func (h *Hub) dropStrayRecipients() error {
	subject, ok := h.roles["workrooms"]
	if !ok || subject == "" {
		return nil
	}
	rooms := slices.Collect(maps.Keys(h.recordTables[subject]))
	for k := range h.hiddenRecords {
		if k.subject == subject {
			rooms = append(rooms, k.id)
		}
	}
	kept := map[string]json.RawMessage{}
	for page, body := range h.annotations {
		sent, changed, err := h.engine.AnnotationsSentTo(body, rooms)
		if err != nil {
			return err
		}
		if changed {
			kept[page] = sent
		}
	}
	if err := h.putAnnotationLists(kept); err != nil {
		return err
	}
	return h.sweepHeldAnnotations(func(_ heldOn, body json.RawMessage) (json.RawMessage, bool, error) {
		return h.engine.AnnotationsSentTo(body, rooms)
	})
}
