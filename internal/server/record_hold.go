package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 窓が中身を持つレコード: 後読みフィールドを名乗った種類（対象の定義の heldLater）のレコードは、窓が名乗った物（POST /api/hold の records）だけを全部渡し、
// ほかは後読みフィールドを抜いて、印 "@unheld": true を付けた行にする。
// 抜くかはフィールドの有無だけで決め、値は解釈しない（決め方は web/src/core/held-records.ts の unheldRecordOf と同じ）

// holdRecords は、窓 c が中身を持つレコードを refs にし、そのうち在る物の行（中身ごと）を返す。
// ビジターの窓（window が false）には、見せるレコードだけを返す（h.mu を持って呼ぶ）
func (h *Hub) holdRecords(c *conn, refs []engine.RecordRef, window bool) []map[string]any {
	c.holdingRecords = make(map[recordKey]bool, len(refs))
	rows := []map[string]any{}
	for _, r := range refs {
		k := recordKey{r.Subject, r.ID}
		if c.holdingRecords[k] {
			continue
		}
		c.holdingRecords[k] = true
		e, ok := h.recordTables[r.Subject][r.ID]
		if ok && (window || h.visitorSeesRecord(r.Subject, r.ID)) {
			rows = append(rows, map[string]any{"subject": r.Subject, "id": r.ID, "record": e.body, "version": e.version})
		}
	}
	return rows
}

// recordsFor は、窓 c に知らせるレコードの行 notices（applyRecords の形）を、窓 c が持つ中身に合わせた物（h.mu を持って呼ぶ）
func (h *Hub) recordsFor(c *conn, notices []map[string]any) []map[string]any {
	out := make([]map[string]any, len(notices))
	for i, n := range notices {
		out[i] = n
		subject, _ := n["subject"].(string)
		id, _ := n["id"].(string)
		body, has := n["record"].(json.RawMessage)
		if !has || string(body) == removedRecord || h.kinds[subject].HeldLater == nil {
			continue
		}
		out[i] = map[string]any{"subject": subject, "id": id, "record": h.recordFor(c, recordKey{subject, id}, body), "version": n["version"]}
	}
	return out
}

// recordFor は、レコード k の本文 body の、窓 c に渡す行: 中身を持つ窓と、窓でない読み（c が nil）には body、ほかには後読みフィールドを抜いた行。
// 表のレコードが同じ本文なら、抜いた行を表に覚える（h.mu を持って呼ぶ）
func (h *Hub) recordFor(c *conn, k recordKey, body json.RawMessage) json.RawMessage {
	later := h.kinds[k.subject].HeldLater
	if later == nil || c == nil || c.holdingRecords[k] {
		return body
	}
	e, ok := h.recordTables[k.subject][k.id]
	same := ok && bytes.Equal(e.body, body)
	if same && e.unheld != nil && e.unheldUnder == later {
		return e.unheld
	}
	row, err := unheldRecord(later, body)
	if err != nil {
		fmt.Fprintln(os.Stderr, stamp(), "the fields read later of", k.subject, k.id, "cannot be left out:", err)
		return body
	}
	if same {
		e.unheld, e.unheldUnder = row, later
		h.recordTables[k.subject][k.id] = e
	}
	return row
}

// unheldRecord は、レコード body から、宣言 later のフィールドを抜いて印を付けた行（条件のフィールドが無いか、抜く物が無ければ body のまま）
func unheldRecord(later *engine.HeldLater, body json.RawMessage) (json.RawMessage, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil {
		return nil, err
	}
	if _, has := fields[later.OnlyWith]; later.OnlyWith != "" && !has {
		return body, nil
	}
	before := len(fields)
	for _, f := range later.Fields {
		delete(fields, f)
	}
	if len(fields) == before {
		return body, nil
	}
	fields["@unheld"] = json.RawMessage("true")
	return json.Marshal(fields)
}
