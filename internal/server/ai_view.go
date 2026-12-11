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
	// ブックスクリーン 1 枚分 screen に、そのステージエントリの AI の応えを待つ物を添える
	withAwaiting := func(screen map[string]json.RawMessage) error {
		var entry stageEntry
		_ = json.Unmarshal(screen["entry"], &entry)
		list, err := o.entryAnnotationsOf(entry.ID)
		if err != nil {
			return err
		}
		screen["awaiting"], _ = json.Marshal(pick(list, awaiting))
		return nil
	}
	// 見えているブックスクリーンが無く、後ろに隠れているブックスクリーンを hidden に分けている間は、一番上に awaiting を置かない（hidden の中だけ）
	if _, covered := view["hidden"]; !covered {
		if err := withAwaiting(view); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	// 後ろに隠れているブックスクリーンと、ほかにも見えているブックスクリーン（alsoShown）の、AI の応えを待つ物も添える
	if raw, ok := view["hidden"]; ok {
		var hidden map[string]json.RawMessage
		if json.Unmarshal(raw, &hidden) == nil && hidden != nil {
			if err := withAwaiting(hidden); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			view["hidden"], _ = json.Marshal(hidden)
		}
	}
	if raw, ok := view["alsoShown"]; ok {
		var also []map[string]json.RawMessage
		if json.Unmarshal(raw, &also) == nil {
			for _, s := range also {
				if err := withAwaiting(s); err != nil {
					http.Error(w, err.Error(), http.StatusInternalServerError)
					return
				}
			}
			view["alsoShown"], _ = json.Marshal(also)
		}
	}
	writeJSON(w, view)
}
