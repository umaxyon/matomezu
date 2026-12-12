package server

// 画面からのインストール（設定の「プラグイン」の節）: 入れる元を読んで確かめてから入れる 2 段。
// 1 段目（Stage…）は、常駐のマシンの場所（フォルダ・matomezu.json・zip）か、窓が送った zip を変換して名乗りを読み、入れたら変わる物を数える（入れる物は変えない）。
// 送られた zip は、保管庫フォルダの plugins の中の . で始まる作業用のフォルダに広げて持つ（立つときに読まず、SetPluginsDir が消す）。
// 2 段目（InstallStaged）は 1 段目の印と、利用者が確かめた id を受け、読み直して同じ id のときだけ入れる

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
)

// maxStagedZip は、窓が送る zip の大きさの上限（node_modules などを除いた開発者プロジェクトが収まる大きさ）
const maxStagedZip = 50 << 20

// maxStaged は、持つ入れる元の数。超えたら古い物から捨てる（確かめのダイアログを閉じずに窓を閉じた物が溜まらないよう）
const maxStaged = 8

// stagePrefix は、送られた zip を広げる作業用のフォルダの名前の頭
const stagePrefix = ".stage-"

// errSourceNotFound は、入れる元のフォルダが無い（画面は「フォルダが見つかりません」と出す）
var errSourceNotFound = errors.New("the folder is not found")

// errStagedChanged は、確かめてから入れるまでに、入れる元の名乗る id が変わった
var errStagedChanged = errors.New("the plugin changed after it was checked")

// stagedSource は、読んだ入れる元
type stagedSource struct {
	order int    // 読んだ順（古い物から捨てる）
	dir   string // 開発者プロジェクトのフォルダ
	temp  string // 消す作業用のフォルダ（常駐のマシンのフォルダを読んだ物は空）
	id    string // 読んだときに名乗った id
}

// StagedPlugin は、読んだ入れる元と、入れたら変わる物（画面の確かめのダイアログに出す）
type StagedPlugin struct {
	Staged      string `json:"staged"` // 2 段目に渡す印
	ID          string `json:"id"`
	Title       string `json:"title"`
	Version     string `json:"version"`
	Description string `json:"description,omitempty"`
	// Installed は、入っている同じ id の物の版（無ければ空）。Linked は、同じ id のリンクした物が足してあるか（入れると入れ替わる）
	Installed string `json:"installed,omitempty"`
	Linked    bool   `json:"linked"`
	// 同じ id の物が足してあれば、入れると無効に戻る。それで読めない物のフォルダへ移る物と止まる物（MovedIfOff と同じ。Broken なら数えられない）
	Moved  []engine.MovedUnit `json:"moved"`
	Stops  []string           `json:"stops"`
	Broken bool               `json:"broken"`
}

// windowsPath は、Windows の形のパス（C:\… や C:/…）
var windowsPath = regexp.MustCompile(`^[A-Za-z]:[\\/]`)

// hostDir は、画面で打たれた場所のパスを常駐から読める形に直す（WSL で動く常駐なら、Windows の形のパスを wslpath で直す）
func hostDir(p string) string {
	p = strings.TrimSpace(p)
	if os.Getenv("WSL_DISTRO_NAME") == "" || !windowsPath.MatchString(p) {
		return p
	}
	b, err := exec.Command("wslpath", "-u", p).Output()
	if err != nil {
		return p
	}
	return strings.TrimSpace(string(b))
}

// StagePath は、常駐のマシンの場所 p（Windows の形でもよい）を入れる元として読む。
// p は開発者プロジェクトのフォルダか、その中の matomezu.json か、開発者プロジェクトを包んだ zip
func (h *Hub) StagePath(p string) (*StagedPlugin, error) {
	at := hostDir(p)
	st, err := os.Stat(at)
	if err != nil {
		return nil, fmt.Errorf("%w: %s", errSourceNotFound, at)
	}
	switch {
	case st.IsDir():
		return h.stage(at, "")
	case filepath.Base(at) == "matomezu.json":
		return h.stage(filepath.Dir(at), "")
	case strings.EqualFold(filepath.Ext(at), ".zip"):
		if st.Size() > maxStagedZip {
			return nil, fmt.Errorf("the zip is larger than %d bytes", maxStagedZip)
		}
		body, err := os.ReadFile(at)
		if err != nil {
			return nil, err
		}
		return h.StageZip(body)
	default:
		return nil, fmt.Errorf("%w: %s is not a folder, a matomezu.json or a zip", errSourceNotFound, at)
	}
}

// StageZip は、窓が送った zip（開発者プロジェクトのフォルダを包んだ物）を入れる元として読む。
// 中のフォルダ 1 つだけを包んだ zip なら、そのフォルダを開発者プロジェクトとして読む
func (h *Hub) StageZip(body []byte) (*StagedPlugin, error) {
	root, err := h.installRoot()
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, err
	}
	temp, err := os.MkdirTemp(root, stagePrefix)
	if err != nil {
		return nil, err
	}
	dir, err := unzipProject(body, temp)
	if err != nil {
		_ = os.RemoveAll(temp)
		return nil, err
	}
	s, err := h.stage(dir, temp)
	if err != nil {
		_ = os.RemoveAll(temp)
	}
	return s, err
}

// stage は、開発者プロジェクト dir を変換して名乗りを読み、印を付けて持つ
func (h *Hub) stage(dir, temp string) (*StagedPlugin, error) {
	b, err := plugin.Build(dir, h.engine.Modules())
	if err != nil {
		return nil, err
	}
	if err := plugin.BuiltinDependency(b.Manifest, h.engine.Builtin); err != nil {
		return nil, err
	}
	m := b.Manifest
	out := &StagedPlugin{ID: m.ID, Title: m.Title, Version: m.Version, Description: m.Description, Moved: []engine.MovedUnit{}, Stops: []string{}}
	h.mu.Lock()
	added := false
	for _, p := range h.plugins {
		if p.Manifest.ID != m.ID {
			continue
		}
		added = true
		if p.Installed {
			out.Installed = p.Manifest.Version
		} else {
			out.Linked = true
		}
	}
	h.mu.Unlock()
	if added {
		moved, broken, stops, err := h.MovedIfOff([]string{m.ID})
		if err != nil {
			return nil, err
		}
		out.Broken = broken
		if moved != nil {
			out.Moved = moved
		}
		if stops != nil {
			out.Stops = stops
		}
	}
	token, err := stageToken()
	if err != nil {
		return nil, err
	}
	out.Staged = token
	h.installMu.Lock()
	defer h.installMu.Unlock()
	if h.staged == nil {
		h.staged = map[string]stagedSource{}
	}
	last := 0
	for _, s := range h.staged {
		last = max(last, s.order)
	}
	h.staged[token] = stagedSource{order: last + 1, dir: dir, temp: temp, id: m.ID}
	for len(h.staged) > maxStaged {
		oldest := ""
		for k, s := range h.staged {
			if oldest == "" || s.order < h.staged[oldest].order {
				oldest = k
			}
		}
		h.dropStaged(oldest)
	}
	return out, nil
}

// InstallStaged は、印 token の入れる元を入れる（InstallPlugin と同じ）。名乗る id が利用者の確かめた id と違えば断る。
// 入れても断られても、印は捨てる（入れ直すときは読み直す）
func (h *Hub) InstallStaged(token, id string) error {
	h.installMu.Lock()
	s, ok := h.staged[token]
	h.installMu.Unlock()
	if !ok {
		return fmt.Errorf("no plugin read as %q: read it again", token)
	}
	defer h.Unstage(token)
	if s.id != id {
		return fmt.Errorf("%w: it was read as %q, not %q", errStagedChanged, s.id, id)
	}
	_, err := h.installPlugin(s.dir, id)
	return err
}

// Unstage は、印 token の入れる元を捨てる（確かめのダイアログで取りやめたとき。無い印は何もしない）
func (h *Hub) Unstage(token string) {
	h.installMu.Lock()
	defer h.installMu.Unlock()
	h.dropStaged(token)
}

// dropStaged は、印 token の入れる元を捨て、作業用のフォルダを消す（installMu を持って呼ぶ）
func (h *Hub) dropStaged(token string) {
	s, ok := h.staged[token]
	if !ok {
		return
	}
	delete(h.staged, token)
	if s.temp != "" {
		_ = os.RemoveAll(s.temp)
	}
}

// removeStageLeftovers は、前に動いた常駐が残した作業用のフォルダを消す
func removeStageLeftovers(root string) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() && strings.HasPrefix(e.Name(), stagePrefix) {
			_ = os.RemoveAll(filepath.Join(root, e.Name()))
		}
	}
}

func stageToken() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

// unzipProject は、zip を dst に広げ、開発者プロジェクトのフォルダを返す。写さない物（plugin.Skipped）は広げない。
// フォルダとふつうのファイルだけを広げ、dst の外を指す物は断る
func unzipProject(body []byte, dst string) (string, error) {
	r, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return "", fmt.Errorf("not a zip: %w", err)
	}
	var total uint64
	for _, f := range r.File {
		name := strings.ReplaceAll(f.Name, `\`, "/")
		clean := path.Clean("/" + name)[1:]
		if clean == "" {
			continue
		}
		if path.IsAbs(name) || clean != strings.TrimSuffix(name, "/") || slices.Contains(strings.Split(clean, "/"), "..") {
			return "", fmt.Errorf("the zip has a path outside its folder: %q", f.Name)
		}
		if slices.ContainsFunc(strings.Split(clean, "/"), plugin.Skipped) {
			continue
		}
		to := filepath.Join(dst, filepath.FromSlash(clean))
		mode := f.Mode()
		switch {
		case mode.IsDir():
			if err := os.MkdirAll(to, 0o755); err != nil {
				return "", err
			}
		case mode.IsRegular():
			total += f.UncompressedSize64
			if total > maxStagedZip*4 {
				return "", fmt.Errorf("the zip is too large when unpacked")
			}
			if err := unzipFile(f, to); err != nil {
				return "", err
			}
		}
	}
	return projectRoot(dst)
}

func unzipFile(f *zip.File, to string) error {
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	in, err := f.Open()
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, io.LimitReader(in, int64(f.UncompressedSize64)+1)); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// projectRoot は、広げた dst の中の開発者プロジェクトのフォルダ: matomezu.json の在る dst か、dst の中にフォルダ 1 つだけが在ればその中
func projectRoot(dst string) (string, error) {
	if _, err := os.Stat(filepath.Join(dst, "matomezu.json")); err == nil {
		return dst, nil
	}
	entries, err := os.ReadDir(dst)
	if err != nil {
		return "", err
	}
	if len(entries) == 1 && entries[0].IsDir() {
		return filepath.Join(dst, entries[0].Name()), nil
	}
	return dst, nil
}
