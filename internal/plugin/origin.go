package plugin

// インストール元: 追加プラグインをどこから入れたか。ホストが入れたときに、写した物のフォルダの中の . で始まるファイルに記録する
// （写すときに . で始まる物は写さないので、入れる元の中身が記録を持ち込めない。写した物と一緒に入れ替わり、取りやめれば一緒に戻る）。
// 入れ直すときに、記録と比べて同じ所から来たかを見る。同じと見るのは、ホストが自分で名指して取った物（npm のレジストリと名前・このマシンの場所）だけ

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/Masterminds/semver/v3"
)

// OriginKind は、インストール元の種類
type OriginKind string

const (
	OriginPath   OriginKind = "path"   // このマシンの場所（フォルダ・zip・tgz）
	OriginNpm    OriginKind = "npm"    // npm のパッケージ
	OriginURL    OriginKind = "url"    // URL の zip・tgz
	OriginUpload OriginKind = "upload" // 画面から送った zip
	// OriginBundled は、同梱プラグイン（実行ファイルに埋め込んだ zip）。画面の設定画面からだけ名指す（利用者が打つ文字からは作らない）
	OriginBundled OriginKind = "bundled"
)

// Source は、利用者が名指したインストール元（Kind で種類を分け、その種類のフィールドだけを持つ。upload は窓が送った zip で、ここでは名指さない。bundled は同梱プラグインの id）。
// 利用者が打つ文字（コマンドの引数・画面の入力Form）は SourceFromText で分ける。種類を知っている呼び手は直に作る
type Source struct {
	Kind OriginKind `json:"kind"` // path・npm・url
	Path string     `json:"path,omitempty"`
	Spec string     `json:"spec,omitempty"` // npm の名前と版（@you/hello@1.2.0）
	URL  string     `json:"url,omitempty"`
	ID   string     `json:"id,omitempty"` // bundled: 同梱プラグインの id
}

// WindowsPath は、Windows の形のパス（C:\… や C:/…）
var WindowsPath = regexp.MustCompile(`^[A-Za-z]:[\\/]`)

// SourceFromText は、利用者が打った text を分ける: http:// か https:// で始まれば URL、場所の形（/・.・~ で始まる、\ を含む、C: のような頭）か
// 在る場所（exists）なら場所、ほかは npm の名前
func SourceFromText(text string, exists func(string) bool) Source {
	t := strings.TrimSpace(text)
	lower := strings.ToLower(t)
	switch {
	case strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://"):
		return Source{Kind: OriginURL, URL: t}
	case strings.ContainsAny(t[:min(len(t), 1)], "/.~") || strings.Contains(t, `\`) || WindowsPath.MatchString(t) || exists(t):
		return Source{Kind: OriginPath, Path: t}
	default:
		return Source{Kind: OriginNpm, Spec: t}
	}
}

// Origin は、インストール元
type Origin struct {
	Kind     OriginKind `json:"kind"`
	Path     string     `json:"path,omitempty"`     // OriginPath: 常駐から見た絶対パス
	Registry string     `json:"registry,omitempty"` // OriginNpm: レジストリ（末尾は /）
	Name     string     `json:"name,omitempty"`     // OriginNpm: パッケージの名前
	URL      string     `json:"url,omitempty"`      // OriginURL
}

// originFile は、写した物のフォルダの中の、インストール元の記録
const originFile = ".origin.json"

// Same は、o と p が同じ所から来たと言えるか。同梱プラグインどうしは言える（入れ替える物は同じ id のフォルダの物なので、id は比べない）。URL と画面から送った物は、いつも言えない
func (o Origin) Same(p Origin) bool {
	if o.Kind != p.Kind {
		return false
	}
	switch o.Kind {
	case OriginPath:
		return o.Path != "" && o.Path == p.Path
	case OriginNpm:
		return o.Name != "" && o.Registry == p.Registry && o.Name == p.Name
	case OriginBundled:
		return true
	default:
		return false
	}
}

// ReadOrigin は、写した物のフォルダ dir のインストール元（記録が無ければ nil）
func ReadOrigin(dir string) (*Origin, error) {
	b, err := os.ReadFile(filepath.Join(dir, originFile))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var o Origin
	if err := json.Unmarshal(b, &o); err != nil {
		return nil, err
	}
	return &o, nil
}

func writeOrigin(dir string, o Origin) error {
	b, err := json.Marshal(o)
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, originFile), b, 0o644)
}

// VersionChange は、入っている物の版から、入れる物の版への変わり方
type VersionChange string

const (
	VersionFirst VersionChange = "first" // 入っていない
	VersionNewer VersionChange = "newer"
	VersionSame  VersionChange = "same"
	VersionOlder VersionChange = "older"
)

// CompareVersion は、入っている版 installed（無ければ空）から、入れる版 incoming への変わり方（semver で比べる。読めない版は同じと見る）
func CompareVersion(installed, incoming string) VersionChange {
	if installed == "" {
		return VersionFirst
	}
	a, err1 := semver.NewVersion(installed)
	b, err2 := semver.NewVersion(incoming)
	if err1 != nil || err2 != nil {
		return VersionSame
	}
	switch b.Compare(a) {
	case 1:
		return VersionNewer
	case -1:
		return VersionOlder
	default:
		return VersionSame
	}
}

// ProjectMark は、開発者プロジェクト dir の写す物（名前と中身）の印。読んでから入れるまでに中身が変わったかを見る
func ProjectMark(dir string) (string, error) {
	files, err := projectFiles(dir)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	for _, name := range slices.Sorted(maps.Keys(files)) {
		fmt.Fprintf(h, "%q\n", name)
		if files[name] == "" {
			continue
		}
		b, err := os.ReadFile(files[name])
		if err != nil {
			return "", err
		}
		fmt.Fprintf(h, "%d\n", len(b))
		h.Write(b)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
