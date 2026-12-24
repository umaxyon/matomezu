package server

// 郵便添付をまとめる口（POST /api/carry-files。画面だけ）: 書庫のページ・バインダ・ブック 1 つを、描くのに使う物ごと運搬ファイルにして置き場に入れ、
// レターが持つ札を返す。まとめるのは今の中身（あとで元を直しても、添えた物は変わらない）。レターが指さないまま起動し直せば消える

import (
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
)

// 画面に返す、添えられない訳（ほかの訳は engine の PackedForMail の Refused のまま）
const carryTooLarge = "too-large"

// errNotCarried は、添えられない物の訳
type errNotCarried struct{ reason string }

func (e errNotCarried) Error() string { return "it cannot be attached: " + e.reason }

// PackCarryFile は、書庫の物 entry を運搬ファイルにして置き場に入れ、郵便添付の札を返す。添えられなければ errNotCarried
func (h *Hub) PackCarryFile(entry string) (map[string]json.RawMessage, error) {
	return h.packCarryFileWithin(entry, carryMax)
}

// packCarryFileWithin は、PackCarryFile の、運搬ファイルと中の物が指すアセットの大きさの合計を most バイトまでにした物
func (h *Hub) packCarryFileWithin(entry string, most int) (map[string]json.RawMessage, error) {
	packed, err := h.packedEntry(entry)
	if err != nil {
		return nil, err
	}
	if packed.Refused != "" {
		return nil, errNotCarried{packed.Refused}
	}
	size := len(packed.File)
	if len(packed.Assets) > carryAssetsMax {
		return nil, errNotCarried{carryTooLarge}
	}
	for _, id := range packed.Assets {
		if size > most {
			break
		}
		a, err := h.store.Asset(id)
		if err != nil {
			return nil, err
		}
		if a == nil {
			return nil, errNotCarried{"broken"}
		}
		size += len(a.Bytes)
	}
	if size > most {
		return nil, errNotCarried{carryTooLarge}
	}
	id, err := h.putCarryFile([]byte(packed.File), append([]string{}, packed.Assets...))
	if err != nil {
		return nil, err
	}
	out := maps.Clone(packed.Attachment)
	for key, value := range map[string]any{"file": id, "size": size, "attachedAt": stamp()} {
		b, err := json.Marshal(value)
		if err != nil {
			return nil, err
		}
		out[key] = b
	}
	return out, nil
}

// packedEntry は、物 entry をまとめる。足りないと答えた物の行を足して、足りるまで呼び直す（頼んだ物は 2 度頼まれないので、書庫の物の数で止まる）
func (h *Hub) packedEntry(entry string) (engine.PackedForMail, error) {
	asked := []string{entry}
	for {
		h.mu.Lock()
		pages, _ := h.rowsOf(asked)
		folders := make([]json.RawMessage, 0, len(h.folders))
		for _, id := range slices.Sorted(maps.Keys(h.folders)) {
			folders = append(folders, h.folders[id].body)
		}
		h.mu.Unlock()
		out, err := h.engine.PackedForMail(pages, folders, entry, asked)
		if err != nil || len(out.Needs) == 0 {
			return out, err
		}
		asked = append(asked, out.Needs...)
	}
}

func (o Options) packCarryFile(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Entry string `json:"entry"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	attachment, err := o.Hub.PackCarryFile(req.Entry)
	var refused errNotCarried
	if errors.As(err, &refused) {
		writeJSON(w, map[string]any{"ok": false, "reason": refused.reason})
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "attachment": attachment})
}
