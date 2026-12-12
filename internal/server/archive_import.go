package server

// プロジェクトのインポート: 画面が上げたプロジェクトアーカイブを読み（archive_read.go）、今の物で確かめた下見を返す。
// 常駐はアーカイブを持っておかない（画面がファイルを持ち、入れるときにもう一度上げる）

import (
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// stagedArchive は、エンジンに渡す読んだアーカイブ（core/archive-import.ts の StagedArchive）
type stagedArchive struct {
	Root     engine.WorkKey       `json:"root"`
	Records  []ArchiveRecord      `json:"records"`
	Books    []engine.ArchiveBook `json:"books"`
	Pages    []ArchiveRow         `json:"pages"`
	Folders  []ArchiveRow         `json:"folders"`
	Counters []storage.Counter    `json:"counters"`
}

// PreviewArchive は、zip のバイト列 b のアーカイブを、元のレコードのフィールドを edits で直して、今の物で確かめた下見（入れてよいかを添える）。
// 読めなければ refusedArchive
func (h *Hub) PreviewArchive(b []byte, edits map[string]string) (json.RawMessage, bool, error) {
	a, err := readArchive(b)
	if err != nil {
		return nil, false, err
	}
	if a.manifest.DataVersion > storage.DataVersion() {
		return nil, false, refusedArchive{archiveNewer}
	}
	return h.previewArchive(a, edits)
}

// previewArchive は、読んだアーカイブ a の下見（読む間だけ h.mu を持つ）
func (h *Hub) previewArchive(a *archived, edits map[string]string) (json.RawMessage, bool, error) {
	staged, err := json.Marshal(stagedArchive{
		Root: a.manifest.Root, Records: a.body.Records, Books: a.body.Books,
		Pages: a.body.Pages, Folders: a.body.Folders, Counters: a.body.Counters,
	})
	if err != nil {
		return nil, false, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	folders := make([]json.RawMessage, 0, len(h.folders))
	for _, f := range slices.Sorted(maps.Keys(h.folders)) {
		folders = append(folders, h.folders[f].body)
	}
	entries := slices.AppendSeq(slices.Collect(maps.Keys(h.pages)), maps.Keys(h.folders))
	return h.engine.ArchivePreview(engine.ArchivePreviewInput{Folders: folders, Entries: entries, Archive: staged, Edits: edits}, hubSource{h})
}

// previewArchiveRequest は、画面が上げたプロジェクトアーカイブの zip の下見を返す（利用者の画面から）。edits は、元のレコードの直したフィールド（JSON の名前 → 値）。
// 受けなければ ok: false と訳（reason）
func (o Options) previewArchiveRequest(w http.ResponseWriter, r *http.Request) {
	edits := map[string]string{}
	if e := r.URL.Query().Get("edits"); e != "" && json.Unmarshal([]byte(e), &edits) != nil {
		http.Error(w, "edits is not a JSON object of strings", http.StatusBadRequest)
		return
	}
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, archiveUploadMax))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		writeJSON(w, map[string]any{"ok": false, "reason": archiveTooLarge})
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	preview, _, err := o.Hub.PreviewArchive(b, edits)
	var refused refusedArchive
	if errors.As(err, &refused) {
		writeJSON(w, map[string]any{"ok": false, "reason": refused.reason})
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true, "preview": preview})
}
