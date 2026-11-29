package launch

// 会話が読み込んだプラグインと、今入っているプラグインの見比べ。
// 動いている Claude Code の会話は、起動したときの hooks.json のコマンドの行・mod・monitor・MCP の引数を使い続ける（プラグインのファイルを入れ替えても変わらない）。
// プラグインを入れる側（scripts/plugin-stamp.ts。開発の取り込みとリリースの包み）が、入れる写しの hooks.json の話しかけのフックの行に
// --reload-stamp=（/reload-plugins で入る分の印）と --restart-stamp=（monitor の分の印。起動し直さないと入らない）を書く。
// フックは自分の行の印（会話が読み込んだ物）と、今入っているプラグインの hooks.json の行の印を比べる。
//
// 今入っているプラグインの場所は、matomezu の marketplace が directory なら、Claude Code の known_marketplaces.json（設定のフォルダの plugins の下）のその path から引く
// （会話はキャッシュでなくその path から読み込む。開発の会話にフックが渡す引数を記録して確かめた。開発の path は git の中の clients/claude-code で印が無いので、何も知らせない）。
// directory でなければ installed_plugins.json の installPath（キャッシュ）から引く。
// どちらも公式に決まった中身ではない（形: {"matomezu": {"source": {"source": "directory", "path"}, ...}} と {"plugins": {"<id>": [{"scope", "installPath", ...}]}}）。
// 読めない・形が違う・範囲が重なって 1 つに決まらないときは、分からないとして何も知らせない。
// PluginRootEnv（フックのプロセスの環境。会話が読み込んだ版の場所）は、installed_plugins.json に無いとき（--plugin-dir）だけ使う。
// matomezu update は別の版のフォルダに入れるので、会話が読み込んだ場所を見ても古いことに気づけないため

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// PluginUpdate は、会話が読み込んだプラグインを、今入っているプラグインと比べた答え
type PluginUpdate string

const (
	UpdateNone    PluginUpdate = "none"    // 今入っている物と同じ
	UpdateUnknown PluginUpdate = "unknown" // 今入っている物の印が読めない（比べられない）
	UpdateReload  PluginUpdate = "reload"  // /reload-plugins で入る分だけが古い（会話の mod が自分で読み直せる）
	UpdateRestart PluginUpdate = "restart" // 起動し直さないと入らない
)

// 印の引数の名前（hooks.json の話しかけのフックの行に、プラグインを入れる側が書く）
const (
	ReloadStampFlag  = "--reload-stamp"
	RestartStampFlag = "--restart-stamp"
)

// Stamps は、プラグインの印（無い物は空）
type Stamps struct {
	Reload  string
	Restart string
}

// Key は、比べた先の印を 1 つの文字列にした物（同じ更新を 2 度数えないための覚えに使う）
func (s Stamps) Key() string {
	return s.Reload + "/" + s.Restart
}

// CompareStamps は、会話が読み込んだ印 loaded を、今入っている印 installed と比べる。
// reloadable は、会話の mod が自分で /reload-plugins を打てると名乗ったか（話しかけのフックの --reloadable）。
// 今入っている側に印が無ければ分からない（印を書かずに入れたプラグイン）。読み込んだ側に印が無ければ、印の無いプラグインを読み込んだ会話（起動し直さないと比べられない）
func CompareStamps(loaded, installed Stamps, reloadable bool) PluginUpdate {
	switch {
	case installed.Reload == "" || installed.Restart == "":
		return UpdateUnknown
	case loaded.Reload == "" || loaded.Restart == "" || loaded.Restart != installed.Restart:
		return UpdateRestart
	case loaded.Reload == installed.Reload:
		return UpdateNone
	case reloadable:
		return UpdateReload
	default:
		return UpdateRestart
	}
}

// InstalledStamps は、今入っている matomezu のプラグインの印（configDir は Claude Code の設定のフォルダ。ConfigDir）。
// pluginRoot は、会話が読み込んだプラグインの場所（CLAUDE_PLUGIN_ROOT。installed_plugins.json に無いときだけ使う）。読めなければ false
func InstalledStamps(configDir, pluginRoot string) (Stamps, bool) {
	dir, ok := installedPath(configDir)
	if !ok {
		if pluginRoot == "" {
			return Stamps{}, false
		}
		dir = pluginRoot
	}
	if dir == "" {
		return Stamps{}, false
	}
	data, err := os.ReadFile(filepath.Join(dir, "hooks", "hooks.json"))
	if err != nil {
		return Stamps{}, false
	}
	return HookStamps(data)
}

// installedPath は、今入っている matomezu のプラグインの場所（directory の marketplace の path か、installed_plugins.json の installPath。無い・1 つに決まらないなら false）
func installedPath(configDir string) (string, bool) {
	if configDir == "" {
		return "", false
	}
	if dir, ok := marketplaceDir(configDir); ok {
		return dir, true
	}
	data, err := os.ReadFile(filepath.Join(configDir, "plugins", "installed_plugins.json"))
	if err != nil {
		return "", false
	}
	var file struct {
		Plugins map[string][]struct {
			InstallPath string `json:"installPath"`
		} `json:"plugins"`
	}
	if json.Unmarshal(data, &file) != nil {
		return "", false
	}
	entries := file.Plugins[PluginID]
	if len(entries) != 1 || entries[0].InstallPath == "" {
		return "", false
	}
	return entries[0].InstallPath, true
}

// marketplaceDir は、known_marketplaces.json の matomezu の marketplace が directory なら、その path（ほかは false）
func marketplaceDir(configDir string) (string, bool) {
	data, err := os.ReadFile(filepath.Join(configDir, "plugins", "known_marketplaces.json"))
	if err != nil {
		return "", false
	}
	var file map[string]struct {
		Source struct {
			Source string `json:"source"`
			Path   string `json:"path"`
		} `json:"source"`
	}
	if json.Unmarshal(data, &file) != nil {
		return "", false
	}
	m := file[marketplaceName]
	if m.Source.Source != "directory" || m.Source.Path == "" {
		return "", false
	}
	return m.Source.Path, true
}

// HookStamps は、hooks.json の中身 data の、話しかけのフック（UserPromptSubmit）の行に書かれた印（どちらかが無ければ false）
func HookStamps(data []byte) (Stamps, bool) {
	var file struct {
		Hooks map[string][]struct {
			Hooks []struct {
				Command string `json:"command"`
			} `json:"hooks"`
		} `json:"hooks"`
	}
	if json.Unmarshal(data, &file) != nil {
		return Stamps{}, false
	}
	for _, group := range file.Hooks["UserPromptSubmit"] {
		for _, h := range group.Hooks {
			fields := strings.Fields(h.Command)
			s := Stamps{Reload: flagValue(fields, ReloadStampFlag), Restart: flagValue(fields, RestartStampFlag)}
			if s.Reload != "" && s.Restart != "" {
				return s, true
			}
		}
	}
	return Stamps{}, false
}

// flagValue は、コマンドの行を空白で分けた fields の、引数 name の値（name=値 か、name の次の語。無ければ空）。
// プラグインを入れる側は name=値 で書く（その引数を知らない古い本体が、値を位置引数と取り違えずに読み飛ばせるように）
func flagValue(fields []string, name string) string {
	for i, f := range fields {
		if v, ok := strings.CutPrefix(f, name+"="); ok {
			return v
		}
		if f == name && i+1 < len(fields) {
			return fields[i+1]
		}
	}
	return ""
}
