package server

// 画面からのインストール（設定の「プラグイン」の節）: 入れる元を読んで確かめてから入れる 2 段。
// 1 段目（Stage…）は、インストール元（plugin_source.go）から取ってきて変換して名乗りを読み、入っている物と比べ、入れたら変わる物を数える（入れる物は変えない）。
// 2 段目（InstallStaged）は 1 段目の印と、利用者が確かめた id を受け、読み直して同じ id のときだけ入れる

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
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
	order  int    // 読んだ順（古い物から捨てる）
	dir    string // 開発者プロジェクトのフォルダ
	temp   string // 消す作業用のフォルダ（常駐のマシンのフォルダを読んだ物は空）
	id     string // 読んだときに名乗った id
	origin plugin.Origin
	mark   string // 読んだときの中身の印（plugin.ProjectMark。入れるまでに変われば断る）
	keepOn bool   // 確かめに「有効のまま入れ替わる」と見せた（StagedPlugin の KeepsOn）
}

// StagedPlugin は、読んだ入れる元と、入れたら変わる物（画面の確かめのダイアログに出す）
type StagedPlugin struct {
	Staged      string `json:"staged"` // 2 段目に渡す印
	ID          string `json:"id"`
	Title       string `json:"title"`
	Version     string `json:"version"`
	Description string `json:"description,omitempty"`
	// Installed は、入っている同じ id の物の版（無ければ空）。Change は、その版からの変わり方
	Installed string               `json:"installed,omitempty"`
	Change    plugin.VersionChange `json:"change"`
	// Origin は、この入れる元のインストール元。InstalledOrigin は、入っている物のインストール元（入っていないか、記録が無ければ無い）。
	// SameOrigin は、入っている物と同じ所から来たと言えるか
	Origin          plugin.Origin  `json:"origin"`
	InstalledOrigin *plugin.Origin `json:"installedOrigin,omitempty"`
	SameOrigin      bool           `json:"sameOrigin"`
	// KeepsOn は、画面で確かめて入れると、有効のまま入れ替わるか（入っている物が動いていて、同じ所から来た物）
	KeepsOn bool `json:"keepsOn"`
	// Unmet は、依存先のうち足りない物（入っていない・版が合わない。有効にしても止まる）
	Unmet []plugin.Unmet `json:"unmet"`
	// 同じ id の物が足してあって KeepsOn でなければ、入れると無効に戻る。それで読めない物のフォルダへ移る物と止まる物（MovedIfOff と同じ。Broken なら数えられない）
	Moved  []engine.MovedUnit `json:"moved"`
	Stops  []string           `json:"stops"`
	Broken bool               `json:"broken"`
}

// hostDir は、画面で打たれた場所のパスを常駐から読める形に直す（~ で始まれば利用者のホームの下。WSL で動く常駐なら、Windows の形のパスを wslpath で直す）
func hostDir(p string) string {
	p = strings.TrimSpace(p)
	if rest, ok := strings.CutPrefix(p, "~"); ok && (rest == "" || rest[0] == '/' || rest[0] == '\\') {
		if home, err := os.UserHomeDir(); err == nil {
			return filepath.Join(home, rest)
		}
	}
	if os.Getenv("WSL_DISTRO_NAME") == "" || !plugin.WindowsPath.MatchString(p) {
		return p
	}
	b, err := exec.Command("wslpath", "-u", p).Output()
	if err != nil {
		return p
	}
	return strings.TrimSpace(string(b))
}

// StageText は、利用者が画面の入力Formに打った text（このマシンの場所・npm の名前・URL。SourceFromText で分ける）を入れる元として読む
func (h *Hub) StageText(text string) (*StagedPlugin, error) {
	return h.StageSource(plugin.SourceFromText(text, func(p string) bool {
		_, err := os.Stat(hostDir(p))
		return err == nil
	}))
}

// StageSource は、インストール元 src から取ってきて、入れる元として読む
func (h *Hub) StageSource(src plugin.Source) (*StagedPlugin, error) {
	f, err := h.fetch(src)
	if err != nil {
		return nil, err
	}
	return h.stageFetched(f)
}

// StageZip は、窓が送った zip（開発者プロジェクトのフォルダを包んだ物）を入れる元として読む。
// 中のフォルダ 1 つだけを包んだ zip なら、そのフォルダを開発者プロジェクトとして読む
func (h *Hub) StageZip(body []byte) (*StagedPlugin, error) {
	f, err := h.unpack(body, plugin.Origin{Kind: plugin.OriginUpload})
	if err != nil {
		return nil, err
	}
	return h.stageFetched(f)
}

// stageFetched は stage。断ったら作業用のフォルダを消す
func (h *Hub) stageFetched(f *fetched) (*StagedPlugin, error) {
	s, err := h.stage(f)
	if err != nil && f.temp != "" {
		_ = os.RemoveAll(f.temp)
	}
	return s, err
}

// stage は、取ってきた入れる元 f を変換して名乗りを読み、入っている物と比べて、印を付けて持つ
func (h *Hub) stage(f *fetched) (*StagedPlugin, error) {
	b, err := plugin.Build(f.dir, h.engine.Modules())
	if err != nil {
		return nil, err
	}
	if err := plugin.BuiltinDependency(b.Manifest, h.engine.Builtin); err != nil {
		return nil, err
	}
	m := b.Manifest
	if err := checkNpm(f, m); err != nil {
		return nil, err
	}
	out := &StagedPlugin{ID: m.ID, Title: m.Title, Version: m.Version, Description: m.Description, Origin: f.origin,
		Unmet: []plugin.Unmet{}, Moved: []engine.MovedUnit{}, Stops: []string{}}
	mark, err := plugin.ProjectMark(f.dir)
	if err != nil {
		return nil, err
	}
	h.mu.Lock()
	added, on := false, false
	manifests := []plugin.Manifest{m}
	for _, p := range h.plugins {
		if p.Manifest.ID != m.ID {
			manifests = append(manifests, p.Manifest)
			continue
		}
		added = true
		on = !slices.Contains(h.disabled, m.ID)
		out.Installed = p.Manifest.Version
	}
	h.mu.Unlock()
	out.Change = plugin.CompareVersion(out.Installed, m.Version)
	if unmet := plugin.Unsatisfied(manifests, func(string) bool { return false })[m.ID]; unmet != nil {
		out.Unmet = unmet
	}
	if root, err := h.installRoot(); err == nil {
		if dir, err := plugin.InstallDir(root, m.ID); err == nil {
			if o, err := plugin.ReadOrigin(dir); err == nil && o != nil {
				out.InstalledOrigin = o
				out.SameOrigin = o.Same(f.origin)
			}
		}
	}
	out.KeepsOn = on && out.SameOrigin // 入れるときに、keepsOn で確かめ直す
	if added && !out.KeepsOn {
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
	h.staged[token] = stagedSource{order: last + 1, dir: f.dir, temp: f.temp, id: m.ID, origin: f.origin, mark: mark, keepOn: out.KeepsOn}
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

// InstallStaged は、画面の口: 利用者が確かめた印 token の入れる元を入れる（installStaged。確かめに有効のまま入れ替わると見せた物は、そうする）
func (h *Hub) InstallStaged(token, id string) error {
	return h.installStaged(token, id, true)
}

// installStaged は、印 token の入れる元を入れる。名乗る id が確かめた id と違うか、読んでから中身が変わっていれば断る。
// shown（利用者が画面の確かめを見て入れた）で、確かめに有効のまま入れ替わると見せていて、今も動いている物を同じ所から来た物に入れ替えるなら、有効のまま入れ替え、
// 新しい物が組めなければ前の物に戻して断る（見せていない物は有効のままにしない）。ほかは無効に戻して足す。入れても断られても、印は捨てる（入れ直すときは読み直す）
func (h *Hub) installStaged(token, id string, shown bool) error {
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
	if mark, err := plugin.ProjectMark(s.dir); err != nil || mark != s.mark {
		return fmt.Errorf("%w: its files changed", errStagedChanged)
	}
	_, err := h.installPlugin(s.dir, id, s.origin, shown && s.keepOn)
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
