package server

// プロジェクトのインポート: 画面が上げたプロジェクトアーカイブを読み（archive_read.go）、今の物で確かめた下見を返す・入れる。
// 常駐はアーカイブを持っておかない（画面がファイルを持ち、入れるときにもう一度上げる）。
// 入れるのは、書く前に同じ h.mu の中で確かめ直し、1 回の書き込みで置く（認可ステップ・フォローステップ・元に戻す・AI 編集チケット・AI を起こす知らせは効かない）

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
	Assets   []string             `json:"assets"`
}

// PreviewArchive は、zip z（大きさ size）のアーカイブを、元のレコードのフィールドを edits で直して、今の物で確かめた下見（入れてよいかを添える）。
// 読めなければ refusedArchive
func (h *Hub) PreviewArchive(z io.ReaderAt, size int64, edits map[string]string) (json.RawMessage, bool, error) {
	a, err := readArchive(z, size)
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
	h.mu.Lock()
	defer h.mu.Unlock()
	in, err := h.importInput(a, edits)
	if err != nil {
		return nil, false, err
	}
	got, importable, err := h.engine.ArchivePreview(in, hubSource{h})
	if err != nil {
		return nil, false, err
	}
	// インポートが触る物（touched）は常駐だけが使う。そのどれかを窓で直していれば、beingEdited を添えて入れられなくする
	var preview map[string]json.RawMessage
	if err := json.Unmarshal(got, &preview); err != nil {
		return nil, false, err
	}
	var touched struct {
		Pages   []string         `json:"pages"`
		Folders []string         `json:"folders"`
		Records []engine.WorkKey `json:"records"`
	}
	if raw, ok := preview["touched"]; ok {
		if err := json.Unmarshal(raw, &touched); err != nil {
			return nil, false, err
		}
		delete(preview, "touched")
	}
	if h.lockedIn(slices.Concat(touched.Pages, touched.Folders), touched.Records) {
		preview["beingEdited"] = json.RawMessage("true")
		preview["importable"] = json.RawMessage("false")
		importable = false
	}
	out, err := json.Marshal(preview)
	return out, importable, err
}

// importInput は、読んだアーカイブ a を今の物で確かめるのにエンジンに渡す物（h.mu を持って呼ぶ）
func (h *Hub) importInput(a *archived, edits map[string]string) (engine.ArchivePreviewInput, error) {
	assets := make([]string, 0, len(a.body.Assets))
	for _, asset := range a.body.Assets {
		assets = append(assets, asset.ID)
	}
	staged, err := json.Marshal(stagedArchive{
		Root: a.manifest.Root, Records: a.body.Records, Books: a.body.Books,
		Pages: a.body.Pages, Folders: a.body.Folders, Counters: a.body.Counters, Assets: assets,
	})
	if err != nil {
		return engine.ArchivePreviewInput{}, err
	}
	folders := make([]json.RawMessage, 0, len(h.folders))
	for _, f := range slices.Sorted(maps.Keys(h.folders)) {
		folders = append(folders, h.folders[f].body)
	}
	entries := slices.AppendSeq(slices.Collect(maps.Keys(h.pages)), maps.Keys(h.folders))
	return engine.ArchivePreviewInput{Folders: folders, Entries: entries, Archive: staged, Edits: edits}, nil
}

// ImportArchive は、zip z（大きさ size）のアーカイブを、元のレコードのフィールドを edits で直して入れる。replace は利用者が入れ替えると決めたか。
// 読めないか、確かめ直して入れられなければ（下見のあとで今の物が変わった・入れ替えの在る無しが replace と違う）refusedArchive
func (h *Hub) ImportArchive(z io.ReaderAt, size int64, edits map[string]string, replace bool) error {
	a, err := readArchive(z, size)
	if err != nil {
		return err
	}
	if a.manifest.DataVersion > storage.DataVersion() {
		return refusedArchive{archiveNewer}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	in, err := h.importInput(a, edits)
	if err != nil {
		return err
	}
	in.Replace = replace
	got, ok, err := h.engine.ArchiveImport(in, hubSource{h})
	if err != nil {
		return err
	}
	if !ok {
		return refusedArchive{archiveNotImportable}
	}
	entries := slices.Concat(got.Cleared.Pages, got.Cleared.Books)
	for _, f := range got.Folders {
		entries = append(entries, f.ID)
	}
	if h.lockedIn(entries, got.Cleared.Records) {
		return refusedArchive{archiveBeingEdited}
	}
	out, err := h.importOutput(a, got)
	if err != nil {
		return err
	}
	plan, err := h.planWrites(out, "", "", stamp(), "")
	if err != nil {
		return err
	}
	if plan == nil {
		return refusedArchive{archiveNotImportable}
	}
	plan.untouched = true
	// 画像は書き込みの前に置く（中身で決まる id なので、在れば同じ物。指されない画像を消すのは常駐が立ち上がるときだけ）
	at := stamp()
	for _, info := range a.body.Assets {
		asset, err := a.image(info.ID)
		if err != nil {
			return err
		}
		asset.CreatedAt = at
		if err := h.store.PutAsset(asset); err != nil {
			return err
		}
	}
	if err := h.store.Apply(plan.batch); err != nil {
		return err
	}
	h.applyWrites(plan, out, Perform{}, "host", "") // 常駐が自分で行った書き込み（窓は by が無い・違う知らせを受けない）
	return nil
}

// importOutput は、エンジンが組んだ書く物 got を、書き込みの形にする: 番号は今の番号と大きい方、アノテーションは消える物と上書きする物の分を消す（h.mu を持って呼ぶ）
func (h *Hub) importOutput(a *archived, got engine.ArchiveImport) (engine.Output, error) {
	out := engine.Output{OK: true, Pages: got.Pages, Folders: got.Folders, Records: got.Records, Books: got.Books, Annotations: map[string]json.RawMessage{}}
	counters, err := h.store.Counters()
	if err != nil {
		return out, err
	}
	next := map[[2]string]int64{}
	for _, c := range counters {
		next[[2]string{c.Subject, c.Scope}] = c.Next
	}
	for _, c := range a.body.Counters {
		if c.Next <= next[[2]string{c.Subject, c.Scope}] {
			continue
		}
		if out.Counters == nil {
			out.Counters = map[string]map[string]int64{}
		}
		if out.Counters[c.Subject] == nil {
			out.Counters[c.Subject] = map[string]int64{}
		}
		out.Counters[c.Subject][c.Scope] = c.Next
	}
	empty := json.RawMessage("[]")
	for _, id := range got.Cleared.Pages {
		if _, has := h.annotations[id]; has {
			out.Annotations[id] = empty
		}
	}
	for _, k := range got.Cleared.Records {
		if _, has := h.recordAnnotations[storage.RecordKey{Subject: k.Subject, Record: k.ID}]; has {
			out.RecordAnnotations = append(out.RecordAnnotations, engine.RecordAnnotations{Subject: k.Subject, ID: k.ID, Annotations: empty})
		}
	}
	for _, id := range got.Cleared.Books {
		if _, has := h.bookAnnotations[id]; has {
			if out.BookAnnotations == nil {
				out.BookAnnotations = map[string]json.RawMessage{}
			}
			out.BookAnnotations[id] = empty
		}
	}
	return out, nil
}

// previewArchiveRequest は、画面が上げたプロジェクトアーカイブの zip の下見を返す（利用者の画面から）。edits は、元のレコードの直したフィールド（JSON の名前 → 値）。
// 受けなければ ok: false と訳（reason）
func (o Options) previewArchiveRequest(w http.ResponseWriter, r *http.Request) {
	edits, z, ok := readArchiveRequest(w, r)
	if !ok {
		return
	}
	defer z.drop()
	preview, _, err := o.Hub.PreviewArchive(z, z.size, edits)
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

// importArchiveRequest は、画面が上げたプロジェクトアーカイブの zip を入れる（利用者の画面から）。edits は下見と同じ、replace は "1" なら入れ替える。
// 受けなければ ok: false と訳（reason。下見の訳と not-importable）
func (o Options) importArchiveRequest(w http.ResponseWriter, r *http.Request) {
	edits, z, ok := readArchiveRequest(w, r)
	if !ok {
		return
	}
	defer z.drop()
	err := o.Hub.ImportArchive(z, z.size, edits, r.URL.Query().Get("replace") == "1")
	var refused refusedArchive
	if errors.As(err, &refused) {
		writeJSON(w, map[string]any{"ok": false, "reason": refused.reason})
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// readArchiveRequest は、上げたアーカイブの zip の本文を一時ファイル z に受け、元のレコードの直したフィールド edits（クエリの JSON）を読む。
// 読めなければ答えを書いて ok が false。ok なら、使い終えたら z.drop を呼ぶ
func readArchiveRequest(w http.ResponseWriter, r *http.Request) (edits map[string]string, z uploadedArchive, ok bool) {
	edits = map[string]string{}
	if e := r.URL.Query().Get("edits"); e != "" && json.Unmarshal([]byte(e), &edits) != nil {
		http.Error(w, "edits is not a JSON object of strings", http.StatusBadRequest)
		return nil, z, false
	}
	f, drop, err := archiveFile()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return nil, z, false
	}
	size, err := io.Copy(f, r.Body)
	if err != nil {
		drop()
		http.Error(w, err.Error(), http.StatusBadRequest)
		return nil, z, false
	}
	return edits, uploadedArchive{f, size, drop}, true
}

// uploadedArchive は、画面が上げたアーカイブの zip（一時ファイル）と、その大きさと、閉じて消す関数
type uploadedArchive struct {
	io.ReaderAt
	size int64
	drop func()
}
