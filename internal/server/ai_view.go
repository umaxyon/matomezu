package server

// AI の view（GET /api/ai/view）: 最後にフォーカスされた窓が見ているもの

import (
	"encoding/json"
	"net/http"
)

func (o Options) aiView(w http.ResponseWriter, r *http.Request) {
	o.waitLatest()
	awaiting := awaitingFor(o.Hub.workroomOfParticipant(participantOf(r)))
	v := o.Hub.View()
	var view map[string]json.RawMessage
	if v == nil || json.Unmarshal(v, &view) != nil || view == nil {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("null"))
		return
	}
	var entry stageEntry
	_ = json.Unmarshal(view["entry"], &entry)
	list, err := o.annotationsOf(entry.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	// コントロールセンターがカレントスクリーンの間は、見えている物が無いので、一番上に awaiting を置かない（hidden の中だけ）
	if _, covered := view["hidden"]; !covered {
		view["awaiting"], _ = json.Marshal(pick(list, awaiting))
	}
	// コントロールセンターがカレントスクリーンの間、後ろに隠れているブックスクリーンが開いているステージエントリの、AI の応えを待つ物も hidden に添える
	if raw, ok := view["hidden"]; ok {
		var hidden map[string]json.RawMessage
		if json.Unmarshal(raw, &hidden) == nil && hidden != nil {
			var hiddenEntry stageEntry
			_ = json.Unmarshal(hidden["entry"], &hiddenEntry)
			hiddenList, err := o.annotationsOf(hiddenEntry.ID)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			hidden["awaiting"], _ = json.Marshal(pick(hiddenList, awaiting))
			view["hidden"], _ = json.Marshal(hidden)
		}
	}
	writeJSON(w, view)
}
