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
	"strconv"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// PreviewArchive は、zip z（大きさ size）のアーカイブを、元のレコードのフィールドを edits で直して、今の物で確かめた下見（入れてよいかを添える）。
// 読めないか、途中でやめられれば refusedArchive
func (h *Hub) PreviewArchive(z io.ReaderAt, size int64, edits map[string]string, steps *archiveSteps) (preview json.RawMessage, err error) {
	err = h.withStagedArchive(z, size, edits, steps, func(s *stagedArchive) error {
		got, now, err := h.engine.ArchivePreview(h.importInput(s, false), hubSource{h}, s)
		if err != nil {
			return err
		}
		preview = got
		hidden, locked := h.hiddenIn(s), h.lockedIn(s.touched(now))
		if hidden == 0 && !locked && s.leftOut == nil {
			return nil
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(got, &fields); err != nil {
			return err
		}
		if hidden > 0 || locked {
			fields["importable"] = json.RawMessage("false")
		}
		// 抜いて入れる画像があれば、leftOutImages を添える（入れてよいかは変えない）
		if s.leftOut != nil {
			if fields["leftOutImages"], err = json.Marshal(s.leftOut); err != nil {
				return err
			}
		}
		// 使わないレコードと同じ id の物は、今の物と id が重なる物に数える
		if hidden > 0 {
			var collisions int
			if err := json.Unmarshal(fields["collisions"], &collisions); err != nil {
				return err
			}
			fields["collisions"] = json.RawMessage(strconv.Itoa(collisions + hidden))
		}
		// インポートが触る物のどれかを窓で直していれば、beingEdited を添える
		if locked {
			fields["beingEdited"] = json.RawMessage("true")
		}
		preview, err = json.Marshal(fields)
		return err
	})
	return preview, err
}

// withStagedArchive は、zip z のアーカイブを読んで中身を確かめ（h.mu の外）、h.mu を持って use を呼ぶ。確かめている間に機能台帳が変わったら、読む所からやり直す
func (h *Hub) withStagedArchive(z io.ReaderAt, size int64, edits map[string]string, steps *archiveSteps, use func(*stagedArchive) error) error {
	defer LeanMemory()()
	for {
		a, err := readArchive(z, size, steps)
		if err != nil {
			return err
		}
		s, err := h.stageArchive(a, edits, steps)
		if err != nil {
			return err
		}
		if done, err := h.useStaged(s, use); done {
			return err
		}
	}
}

// useStaged は、確かめたアーカイブ s で、h.mu を持って use を呼ぶ。確かめた機能台帳が今の物でなければ、呼ばずに done が false
func (h *Hub) useStaged(s *stagedArchive, use func(*stagedArchive) error) (done bool, err error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.engine.Assemblies() != s.assembled {
		return false, nil
	}
	return true, use(s)
}

// importInput は、確かめたアーカイブ s を今の物で確かめるのにエンジンに渡す物（h.mu を持って呼ぶ）
func (h *Hub) importInput(s *stagedArchive, replace bool) engine.ArchiveImportInput {
	return engine.ArchiveImportInput{Folders: h.folderBodies(), Archive: s.forEngine(), Found: s.found, Replace: replace}
}

// folderBodies は、今のフォルダの行の全部の本文（id の順。h.mu を持って呼ぶ）
func (h *Hub) folderBodies() []json.RawMessage {
	out := make([]json.RawMessage, 0, len(h.folders))
	for _, f := range slices.Sorted(maps.Keys(h.folders)) {
		out = append(out, h.folders[f].body)
	}
	return out
}

// hiddenIn は、アーカイブ s のレコードのうち、今の定義と違う版で書いて使わないレコード（hiddenRecords）と id が重なる物の数（h.mu を持って呼ぶ）
func (h *Hub) hiddenIn(s *stagedArchive) int {
	n := 0
	for _, r := range s.body.Records {
		if h.hiddenRecords[recordKey{r.Subject, r.ID}] {
			n++
		}
	}
	return n
}

// touched は、インポートが触る物: アーカイブの中身と、入れ替える今の範囲 now の、ページとフォルダ（ブックも）の id と、レコード
func (s *stagedArchive) touched(now engine.ArchiveScope) (entries []string, records []engine.WorkKey) {
	entries, records = slices.Concat(now.Pages, now.Folders), slices.Clone(now.Records)
	for _, r := range slices.Concat(s.body.Pages, s.body.Folders) {
		entries = append(entries, r.ID)
	}
	for _, r := range s.body.Records {
		records = append(records, engine.WorkKey{Subject: r.Subject, ID: r.ID})
	}
	return entries, records
}

// ImportArchive は、zip z（大きさ size）のアーカイブを、元のレコードのフィールドを edits で直して入れる。replace は利用者が入れ替えると決めたか。
// 読めないか、途中でやめられるか、確かめ直して入れられなければ（下見のあとで今の物が変わった・入れ替えの在る無しが replace と違う）refusedArchive
func (h *Hub) ImportArchive(z io.ReaderAt, size int64, edits map[string]string, replace bool, steps *archiveSteps) error {
	return h.withStagedArchive(z, size, edits, steps, func(s *stagedArchive) error { return h.importStaged(s, replace, steps) })
}

// importStaged は、確かめたアーカイブ s を入れる（h.mu を持って呼ぶ）
func (h *Hub) importStaged(s *stagedArchive, replace bool, steps *archiveSteps) error {
	if h.hiddenIn(s) > 0 {
		return refusedArchive{archiveNotImportable}
	}
	got, ok, err := h.engine.ArchiveImport(h.importInput(s, replace), hubSource{h}, s)
	if err != nil {
		return err
	}
	if !ok {
		return refusedArchive{archiveNotImportable}
	}
	entries, records := s.touched(got.Now)
	for _, f := range got.Folders {
		entries = append(entries, f.ID)
	}
	if h.lockedIn(entries, records) {
		return refusedArchive{archiveBeingEdited}
	}
	out, err := h.importOutput(s, got)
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
	if !steps.startWriting() {
		return refusedArchive{archiveCancelled}
	}
	// 画像は書き込みの前に置く（中身で決まる id なので、在れば同じ物。指されない画像を消すのは常駐が立ち上がるときだけ）
	at := stamp()
	_ = steps.at(workPutImages, 0)
	for i, info := range s.body.Assets {
		asset, err := s.image(info.ID)
		if err != nil {
			return err
		}
		asset.CreatedAt = at
		if err := h.store.PutAsset(asset); err != nil {
			return err
		}
		_ = steps.at(workPutImages, float64(i+1)/float64(len(s.body.Assets)))
	}
	plan.batch.Progress = func(part float64) { _ = steps.at(workStore, part) }
	if err := h.store.Apply(plan.batch); err != nil {
		return err
	}
	plan.progress = func(part float64) { _ = steps.at(workHold, part) }
	h.applyWrites(plan, out, Perform{}, "host", "") // 常駐が自分で行った書き込み（窓は by が無い・違う知らせを受けない）
	return nil
}

// importOutput は、エンジンが組んだ書く物 got に、アーカイブの物をそのまま入れる分を足して、書き込みの形にする:
// 番号は今の番号と大きい方、アノテーションは消える物と上書きする物の分を消す（h.mu を持って呼ぶ）
func (h *Hub) importOutput(s *stagedArchive, got engine.ArchiveImport) (engine.Output, error) {
	out := engine.Output{OK: true, Records: got.Records, Books: got.Books, Annotations: map[string]json.RawMessage{}}
	written := map[string]bool{}
	for _, c := range got.Records {
		written[ArchiveRecord{Subject: c.Subject, ID: c.ID}.key()] = true
	}
	for i, r := range s.body.Records {
		if !written[r.key()] {
			out.Records = append(out.Records, engine.RecordChange{Subject: r.Subject, ID: r.ID, Record: r.Body, Keys: s.checked[i].Keys, Search: s.checked[i].Search})
		}
	}
	skip := map[string]bool{}
	for _, id := range slices.Concat(got.LeftOut.Pages, got.LeftOut.Folders) {
		skip[id] = true
	}
	for _, p := range s.body.Pages {
		if !skip[p.ID] {
			out.Pages = append(out.Pages, engine.RowChange{ID: p.ID, Row: p.Body})
		}
	}
	for _, id := range got.GonePages {
		out.Pages = append(out.Pages, engine.RowChange{ID: id, Removed: true})
	}
	for _, f := range got.Folders {
		skip[f.ID] = true
		f.Removed = len(f.Row) == 0
		out.Folders = append(out.Folders, f)
	}
	for _, f := range s.body.Folders {
		if !skip[f.ID] {
			out.Folders = append(out.Folders, engine.RowChange{ID: f.ID, Row: f.Body})
		}
	}
	counters, err := h.store.Counters()
	if err != nil {
		return out, err
	}
	next := map[[2]string]int64{}
	for _, c := range counters {
		next[[2]string{c.Subject, c.Scope}] = c.Next
	}
	for _, c := range s.body.Counters {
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
	entries, records := s.touched(got.Now)
	for _, id := range entries {
		if _, has := h.annotations[id]; has {
			out.Annotations[id] = empty
		}
		if _, has := h.bookAnnotations[id]; has {
			if out.BookAnnotations == nil {
				out.BookAnnotations = map[string]json.RawMessage{}
			}
			out.BookAnnotations[id] = empty
		}
	}
	cleared := map[engine.WorkKey]bool{}
	for _, k := range records {
		if _, has := h.recordAnnotations[storage.RecordKey{Subject: k.Subject, Record: k.ID}]; has && !cleared[k] {
			cleared[k] = true
			out.RecordAnnotations = append(out.RecordAnnotations, engine.RecordAnnotations{Subject: k.Subject, ID: k.ID, Annotations: empty})
		}
	}
	return out, nil
}

// previewArchiveRequest は、画面が上げたプロジェクトアーカイブの zip の下見を返す（利用者の画面から）。edits は、元のレコードの直したフィールド（JSON の名前 → 値）。
// HTTP レスポンスの本文は、進み具合の行（archiveStep）と、答えの行。受けなければ ok: false と訳（reason）、行えなければ ok: false と error
func (o Options) previewArchiveRequest(w http.ResponseWriter, r *http.Request) {
	dir, err := o.Hub.tempRoot()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	answerArchive(w, r, dir, previewSpans, &archiveStop{}, func(edits map[string]string, z uploadedArchive, steps *archiveSteps) (map[string]any, error) {
		preview, err := o.Hub.PreviewArchive(z, z.size, edits, steps)
		return map[string]any{"ok": true, "preview": preview}, err
	})
}

// importArchiveRequest は、画面が上げたプロジェクトアーカイブの zip を入れる（利用者の画面から）。edits は下見と同じ、replace は "1" なら入れ替える。
// import は、やめるとき（cancelArchiveRequest）に名指す、画面が付けた名前。HTTP レスポンスの本文は下見と同じ（訳は、下見の訳と not-importable・being-edited・cancelled）
func (o Options) importArchiveRequest(w http.ResponseWriter, r *http.Request) {
	stop := o.Hub.importStops.named(r.URL.Query().Get("import"))
	dir, err := o.Hub.tempRoot()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	answerArchive(w, r, dir, importSpans, stop, func(edits map[string]string, z uploadedArchive, steps *archiveSteps) (map[string]any, error) {
		return map[string]any{"ok": true}, o.Hub.ImportArchive(z, z.size, edits, r.URL.Query().Get("replace") == "1", steps)
	})
}

// cancelArchiveRequest は、インポート import（まだ届いていない物も）をやめさせる（利用者の画面から）。stopped は、何も変えずに終わると決まったか。
// 書き込みを始めた後なら何もせず false（入ったかは、インポートの呼び出しの結果で分かる）
func (o Options) cancelArchiveRequest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Import string `json:"import"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if in.Import == "" {
		http.Error(w, "give import", http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]any{"stopped": o.Hub.importStops.named(in.Import).cancel()})
}

// answerArchive は、上げたアーカイブの zip を受けて do を行い、進み具合の行と、do の答えの行を返す（stop でやめる）
func answerArchive(w http.ResponseWriter, r *http.Request, dir string, spans map[archiveWork]archiveSpan, stop *archiveStop, do func(edits map[string]string, z uploadedArchive, steps *archiveSteps) (map[string]any, error)) {
	edits, z, ok := readArchiveRequest(w, r, dir)
	if !ok {
		return
	}
	defer z.drop()
	lines := newArchiveLines(w)
	steps := newArchiveSteps(r.Context(), spans, stop, lines.tell)
	answer, err := do(edits, z, steps)
	var refused refusedArchive
	switch {
	case errors.As(err, &refused):
		answer = map[string]any{"ok": false, "reason": refused.reason}
	case err != nil:
		answer = map[string]any{"ok": false, "error": err.Error()}
	}
	lines.end(answer)
}

// readArchiveRequest は、上げたアーカイブの zip の本文を一時ファイル z に受け、元のレコードの直したフィールド edits（クエリの JSON）を読む。
// 読めなければ答えを書いて ok が false。ok なら、使い終えたら z.drop を呼ぶ
func readArchiveRequest(w http.ResponseWriter, r *http.Request, dir string) (edits map[string]string, z uploadedArchive, ok bool) {
	edits = map[string]string{}
	if e := r.URL.Query().Get("edits"); e != "" && json.Unmarshal([]byte(e), &edits) != nil {
		http.Error(w, "edits is not a JSON object of strings", http.StatusBadRequest)
		return nil, z, false
	}
	f, drop, err := archiveFile(dir)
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
