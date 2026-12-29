package program

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// Files は、利用者のホームフォルダ Home の、Antigravity がプラグインを読む置き場。端末のコマンド agy が無いとき、agy の代わりに matomezu のプラグインを出し入れする。
// デスクトップ版は、ここに置いたフォルダを動いている間にも読み込む（agy plugin install が置く所と同じ）
type Files struct{ Home string }

// NotFoundText は、デスクトップ版も端末のコマンド agy も見つからないときに、利用者に伝える文
const NotFoundText = "Antigravity was not found. If you use the Antigravity app, open it once, then run this again (to use it in WSL, open the app connected to WSL)"

// PlacedText は、agy を使わずにプラグインを置いたあとに、利用者に伝える文
const PlacedText = "If matomezu does not work in the Antigravity app (such as after an Antigravity update), install the Antigravity CLI (agy), then run: matomezu plugin install antigravity"

const manifestFile = "plugin.json"

// configDir は、dir（利用者のホーム）の、CLI とデスクトップ版が共に読む設定のフォルダ
func configDir(dir string) string { return filepath.Join(dir, ".gemini", "config") }

func (f Files) config() string { return filepath.Join(configDir(f.Home), "config.json") }

// imports は、agy が、自分の入れたプラグインを書き留めるファイル（デスクトップ版は読まない）
func (f Files) imports() string { return filepath.Join(configDir(f.Home), "import_manifest.json") }

func (f Files) plugin() string { return filepath.Join(configDir(f.Home), "plugins", PluginName) }

// AppUsed は、デスクトップ版を一度でも開いたか（開くとできるフォルダを見る）
func (f Files) AppUsed() bool {
	info, err := os.Stat(filepath.Join(f.Home, ".gemini", "antigravity"))
	return err == nil && info.IsDir()
}

// Placed は、matomezu のプラグインが置いてあるか
func (f Files) Placed() bool {
	_, err := os.Stat(filepath.Join(f.plugin(), manifestFile))
	return err == nil
}

// Status は、置いてあるプラグインの版と有効・無効（無ければ版が空）。無効は agy とデスクトップ版が設定に書く
func (f Files) Status() (version string, enabled bool, err error) {
	version = pluginVersion(filepath.Join(f.plugin(), manifestFile))
	if version == "" {
		return "", false, nil
	}
	settings, err := agentio.ReadJSONObject(f.config())
	if err != nil {
		return "", false, err
	}
	plugins, _ := settings["plugins"].(map[string]any)
	own, _ := plugins[PluginName].(map[string]any)
	on, written := own["enabled"].(bool)
	return version, on || !written, nil
}

// KnownToAgy は、置いてあるプラグインを agy が入れたか（agy の書き留めに在るか）
func (f Files) KnownToAgy() bool {
	manifest, err := agentio.ReadJSONObject(f.imports())
	if err != nil {
		return false
	}
	list, _ := manifest["imports"].([]any)
	return slices.ContainsFunc(list, isOwnImport)
}

func isOwnImport(v any) bool {
	item, _ := v.(map[string]any)
	return item["name"] == PluginName
}

// Place は、フォルダ from のプラグインを置く（在れば、その中身に替える）。
// Windows ではサイドカーの作業フォルダを消せないので、フォルダごとでなくファイルを替える。版を書いた plugin.json を最後に替え、途中で止まれば、次に入れるときに置き直されるようにする
func (f Files) Place(from string) error {
	from, err := filepath.EvalSymlinks(from) // WalkDir は、リンクのフォルダの中へ入らない
	if err != nil {
		return err
	}
	kept := map[string]bool{manifestFile: true}
	err = filepath.WalkDir(from, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(from, path)
		if err != nil {
			return err
		}
		if d.IsDir() {
			return os.MkdirAll(filepath.Join(f.plugin(), rel), 0o755)
		}
		kept[rel] = true
		if rel == manifestFile {
			return nil
		}
		return copyFile(path, filepath.Join(f.plugin(), rel))
	})
	if err != nil {
		return err
	}
	if err := f.removeFiles(func(rel string) bool { return !kept[rel] }); err != nil {
		return err
	}
	return copyFile(filepath.Join(from, manifestFile), filepath.Join(f.plugin(), manifestFile))
}

func copyFile(from, to string) error {
	data, err := os.ReadFile(from)
	if err != nil {
		return err
	}
	return os.WriteFile(to, data, 0o644)
}

// removeFiles は、置いてあるプラグインのファイルのうち、drop の答えた物を消す
func (f Files) removeFiles(drop func(rel string) bool) error {
	return filepath.WalkDir(f.plugin(), func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(f.plugin(), path)
		if err != nil || !drop(rel) {
			return err
		}
		return os.Remove(path)
	})
}

// SetEnabled は、プラグインを有効・無効にする（agy plugin enable・disable と同じ所に書き、ほかの項目は残す）
func (f Files) SetEnabled(enabled bool) error {
	return f.changePlugins(func(plugins map[string]any) bool {
		own, ok := plugins[PluginName].(map[string]any)
		if !ok {
			own = map[string]any{}
			plugins[PluginName] = own
		}
		own["enabled"] = enabled
		return true
	})
}

// changePlugins は、設定のプラグインの項目を change で変え、変わったら書く
func (f Files) changePlugins(change func(plugins map[string]any) bool) error {
	settings, err := agentio.ReadJSONObject(f.config())
	if err != nil {
		return err
	}
	plugins, ok := settings["plugins"].(map[string]any)
	if !ok {
		if settings["plugins"] != nil {
			return errors.New("plugins is not an object")
		}
		plugins = map[string]any{}
		settings["plugins"] = plugins
	}
	if !change(plugins) {
		return nil
	}
	return agentio.WriteJSONObject(f.config(), settings, "config.json.matomezu-*")
}

// Remove は、置いてあるプラグインと、設定と agy の書き留めの matomezu の項目を消し、プラグインが在ったかを返す（agy plugin uninstall と同じ所を消す）。
// 置いてあると見分ける plugin.json を最後に消し、途中で失敗しても、打ち直せば続きから消せるようにする
func (f Files) Remove() (bool, error) {
	if !f.Placed() {
		return false, nil
	}
	if err := errors.Join(
		f.removeFiles(func(rel string) bool { return rel != manifestFile }),
		f.changePlugins(func(plugins map[string]any) bool {
			_, had := plugins[PluginName]
			delete(plugins, PluginName)
			return had
		}),
		f.forgetImport(),
	); err != nil {
		return true, err
	}
	if err := os.Remove(filepath.Join(f.plugin(), manifestFile)); err != nil {
		return true, err
	}
	// Windows では、サイドカーが止まるまで作業フォルダを消せず、空のフォルダが残ることがある（プラグインとしては読まれない）
	_ = os.RemoveAll(f.plugin())
	return true, nil
}

func (f Files) forgetImport() error {
	if !f.KnownToAgy() {
		return nil
	}
	manifest, err := agentio.ReadJSONObject(f.imports())
	if err != nil {
		return err
	}
	list, _ := manifest["imports"].([]any)
	manifest["imports"] = slices.DeleteFunc(list, isOwnImport)
	return agentio.WriteJSONObject(f.imports(), manifest, "import_manifest.json.matomezu-*")
}
