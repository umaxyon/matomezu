package server

// 追加プラグインの画面の口: ファイルを渡し、リンク・インストール・アンインストール・無効にし、無効やアンインストールで移る物を先に答える。口の一覧は server.go

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
)

func (o Options) pluginFile(w http.ResponseWriter, r *http.Request) {
	files, _ := o.Hub.Plugins()
	n := slices.IndexFunc(files, func(p PluginFiles) bool { return p.ID == r.PathValue("id") })
	if n < 0 {
		http.NotFound(w, r)
		return
	}
	p := files[n]
	w.Header().Set("Cache-Control", "no-cache")
	switch {
	case r.PathValue("file") == "ui.js" && p.UI != nil:
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		_, _ = w.Write(p.UI)
	case r.PathValue("file") == "ui.css" && p.CSS != nil:
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
		_, _ = w.Write(p.CSS)
	default:
		http.NotFound(w, r)
	}
}

func (o Options) linkPlugin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Dir string `json:"dir"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.Dir == "" {
		http.Error(w, "the body must be {\"dir\"}", http.StatusBadRequest)
		return
	}
	id, err := o.Hub.LinkPlugin(req.Dir)
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "reason": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "id": id})
}

// installPlugin は、開発者プロジェクトのフォルダ dir（常駐から見た道）を保管庫フォルダに写して入れる（install-plugin）
func (o Options) installPlugin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Dir string `json:"dir"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.Dir == "" {
		http.Error(w, "the body must be {\"dir\"}", http.StatusBadRequest)
		return
	}
	id, err := o.Hub.InstallPlugin(req.Dir)
	if err != nil {
		writeJSON(w, map[string]any{"ok": false, "reason": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "id": id})
}

// uninstallPlugin は、入れた追加プラグイン id を外し、写した物を消す（uninstall-plugin と、設定画面のアンインストール）
func (o Options) uninstallPlugin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.ID == "" {
		http.Error(w, "the body must be {\"id\"}", http.StatusBadRequest)
		return
	}
	if err := o.Hub.UninstallPlugin(req.ID); err != nil {
		// 画面は「理由は AI に聞いてください」と出すので、AI が読める常駐のログにも残す
		fmt.Fprintf(os.Stderr, "uninstall-plugin %s: refused: %v\n", req.ID, err)
		writeJSON(w, map[string]any{"ok": false, "reason": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func (o Options) unlinkPlugin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.ID == "" {
		http.Error(w, "the body must be {\"id\"}", http.StatusBadRequest)
		return
	}
	if err := o.Hub.UnlinkPlugin(req.ID); err != nil {
		writeJSON(w, map[string]any{"ok": false, "reason": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// disablePluginsFromScreen は、画面の口: 起動エラーの画面の［無効にして開く］
func (o Options) disablePluginsFromScreen(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []string `json:"ids"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || len(req.IDs) == 0 || slices.Contains(req.IDs, "") {
		http.Error(w, "the body must be {\"ids\"}", http.StatusBadRequest)
		return
	}
	for _, id := range req.IDs {
		if err := o.Hub.DisableFromScreen(id); err != nil && !errors.Is(err, errNoPlugin) {
			writeJSON(w, map[string]any{"ok": false, "id": id, "reason": err.Error()})
			return
		}
	}
	writeJSON(w, map[string]any{"ok": true})
}

// movedIfOff は、画面の口: 追加プラグイン ids を無効にしたら読めない物のフォルダへ移る物 moved と、依存先が足りなくなって止まる、今動いている追加プラグイン stops（書かない）。
// 読めない物のフォルダの行が形に合わなければ { ok: false, reason: "broken", stops }
func (o Options) movedIfOff(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []string `json:"ids"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || len(req.IDs) == 0 || slices.Contains(req.IDs, "") {
		http.Error(w, "the body must be {\"ids\"}", http.StatusBadRequest)
		return
	}
	moved, broken, stops, err := o.Hub.MovedIfOff(req.IDs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if broken {
		writeJSON(w, map[string]any{"ok": false, "reason": "broken", "stops": stops})
		return
	}
	if moved == nil {
		moved = []engine.MovedUnit{}
	}
	writeJSON(w, map[string]any{"ok": true, "moved": moved, "stops": stops})
}

// ifUninstalled は、画面の口: 入れた追加プラグイン id をアンインストールしたら移る物・止まる物・消えるアノテーションの数（書かない。アンインストールの確かめ）
func (o Options) ifUninstalled(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.ID == "" {
		http.Error(w, "the body must be {\"id\"}", http.StatusBadRequest)
		return
	}
	moved, broken, stops, annotations, err := o.Hub.IfUninstalled(req.ID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if broken {
		writeJSON(w, map[string]any{"ok": false, "reason": "broken", "stops": stops, "annotations": annotations})
		return
	}
	if moved == nil {
		moved = []engine.MovedUnit{}
	}
	writeJSON(w, map[string]any{"ok": true, "moved": moved, "stops": stops, "annotations": annotations})
}

// stagedAnswer は、入れる元を読んだ答え。断られたら、フォルダが無いときは reason "not-found"、ほかはログに理由を残して reason "refused"
func stagedAnswer(w http.ResponseWriter, what string, s *StagedPlugin, err error) {
	if err != nil {
		fmt.Fprintf(os.Stderr, "install-plugin from the screen (%s): refused: %v\n", what, err)
		reason := "refused"
		if errors.Is(err, errSourceNotFound) {
			reason = "not-found"
		}
		writeJSON(w, map[string]any{"ok": false, "reason": reason})
		return
	}
	writeJSON(w, map[string]any{"ok": true, "plugin": s})
}

// stagePath は、画面の口: 常駐のマシンの場所 path（フォルダ・matomezu.json・zip）を、インストールする前に読む（インストールの 1 段目）
func (o Options) stagePath(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || strings.TrimSpace(req.Path) == "" {
		http.Error(w, "the body must be {\"path\"}", http.StatusBadRequest)
		return
	}
	s, err := o.Hub.StagePath(req.Path)
	stagedAnswer(w, req.Path, s, err)
}

// stageZip は、画面の口: 窓が送った zip（本文のバイト列）を、インストールする前に読む（インストールの 1 段目）
func (o Options) stageZip(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxStagedZip+1))
	if err != nil || len(body) > maxStagedZip {
		writeJSON(w, map[string]any{"ok": false, "reason": "too-large"})
		return
	}
	s, err := o.Hub.StageZip(body)
	stagedAnswer(w, "zip", s, err)
}

// installStaged は、画面の口: 読んだ入れる元 staged を、利用者が確かめた id のときだけインストールする（インストールの 2 段目）
func (o Options) installStaged(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Staged string `json:"staged"`
		ID     string `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.Staged == "" || req.ID == "" {
		http.Error(w, "the body must be {\"staged\", \"id\"}", http.StatusBadRequest)
		return
	}
	if err := o.Hub.InstallStaged(req.Staged, req.ID); err != nil {
		fmt.Fprintf(os.Stderr, "install-plugin %s from the screen: refused: %v\n", req.ID, err)
		writeJSON(w, map[string]any{"ok": false, "reason": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// unstage は、画面の口: 読んだ入れる元 staged を捨てる（確かめのダイアログで取りやめた）
func (o Options) unstage(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Staged string `json:"staged"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&req); err != nil || req.Staged == "" {
		http.Error(w, "the body must be {\"staged\"}", http.StatusBadRequest)
		return
	}
	o.Hub.Unstage(req.Staged)
	writeJSON(w, map[string]any{"ok": true})
}
