package program

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// matomezu plugin install antigravity が、利用者に訊いてから Antigravity の設定に書く、matomezu の MCP 公開ツールを呼ぶ許可。プラグインを外すときに消す

// ServerName は、Antigravity が付けるプラグインの MCP のサーバー名（プラグインの名前と、mcp_config.json のサーバーの名前を _ でつないだ物）
const ServerName = PluginName + "_matomezu"

// allowPrefix は、matomezu のプラグインの MCP 公開ツールを呼ぶ許可の項目の頭
const allowPrefix = "mcp(" + ServerName + "/"

// AllowAsk は、許可を書いてよいかを訊く文（端末のときだけ）
const AllowAsk = "Antigravity (the CLI and the desktop app) asks before each call of a matomezu tool. Let it call matomezu's tools without asking (this adds them to the allowed tools in %s)? [Y/n] "

// AllowedText は、許可を書いたこと
const AllowedText = "Antigravity calls matomezu's tools without asking now."

// AllowFixText は、書かなかったときの直し方
const AllowFixText = "Antigravity asks before each call of a matomezu tool: choose \"always allow\" there, or run matomezu plugin install antigravity again in a terminal."

// AllowsRemovedText は、許可を消したこと（消した設定のパスを入れる）
const AllowsRemovedText = "removed the permission to call matomezu's tools without asking from %s"

// AllowsStayText は、許可を消せなかったこと（設定のパスと誤りを入れる）
const AllowsStayText = "could not remove the permission to call matomezu's tools from %s (%v). Delete the lines that start with " + allowPrefix + " there yourself."

// AllowFile は、ツールを呼ぶ許可を持つ Antigravity の設定のファイル。keys は、許可の並び allow を持つ所までの項目の名前
type AllowFile struct {
	Path string
	keys []string
}

// SharedAllows は、dir（利用者のホーム）の、CLI とデスクトップ版が共に読む設定。アプリも書く
func SharedAllows(dir string) AllowFile {
	return AllowFile{filepath.Join(dir, ".gemini", "config", "config.json"), []string{"userSettings", "globalPermissionGrants"}}
}

// CLIAllows は、dir（利用者のホーム）の、CLI だけが読む設定。matomezu はここに許可を書かず、あれば消す
func CLIAllows(dir string) AllowFile {
	return AllowFile{filepath.Join(dir, ".gemini", "antigravity-cli", "settings.json"), []string{"permissions"}}
}

// Allows は、MCP 公開ツール tools を呼ぶ許可の項目
func Allows(tools []string) []string {
	allows := make([]string, 0, len(tools))
	for _, t := range tools {
		allows = append(allows, allowPrefix+t+")")
	}
	return allows
}

// Missing は、設定に無い、許可 allows の項目（設定が無ければ全部。読めないか知らない形なら誤り）
func (f AllowFile) Missing(allows []string) ([]string, error) {
	_, _, have, err := f.read()
	if err != nil {
		return nil, err
	}
	return missingAllows(have, allows), nil
}

// Add は、設定を読み直して、許可 allows の足りない項目を足す（ほかの項目はそのまま。読めないか知らない形なら、書かずに誤り）
func (f AllowFile) Add(allows []string) error {
	settings, holder, have, err := f.read()
	if err != nil {
		return err
	}
	for _, a := range missingAllows(have, allows) {
		have = append(have, a)
	}
	holder["allow"] = have
	return f.write(settings)
}

// Remove は、matomezu のプラグインの MCP 公開ツールを呼ぶ許可だけを消し、消したかを返す（無ければ書かない。読めないか知らない形なら、書かずに誤り）
func (f AllowFile) Remove() (bool, error) {
	settings, holder, have, err := f.read()
	if err != nil {
		return false, err
	}
	kept := slices.DeleteFunc(slices.Clone(have), func(a any) bool {
		s, ok := a.(string)
		return ok && strings.HasPrefix(s, allowPrefix)
	})
	if len(kept) == len(have) {
		return false, nil
	}
	holder["allow"] = kept
	return true, f.write(settings)
}

func missingAllows(have []any, allows []string) []string {
	var missing []string
	for _, a := range allows {
		if !slices.Contains(have, any(a)) {
			missing = append(missing, a)
		}
	}
	return missing
}

// read は、設定の全体・許可の並びを持つ所・許可の並びを読む（無い所は空で作る）
func (f AllowFile) read() (settings, holder map[string]any, allow []any, err error) {
	data, err := os.ReadFile(f.Path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, nil, nil, err
	}
	settings = map[string]any{}
	if len(bytes.TrimSpace(data)) > 0 {
		// 大きな数を崩さないよう、数は書かれたとおりに持つ
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&settings); err != nil {
			return nil, nil, nil, err
		}
		if _, err := dec.Token(); !errors.Is(err, io.EOF) {
			return nil, nil, nil, errors.New("there is something after the JSON object")
		}
		if settings == nil {
			settings = map[string]any{}
		}
	}
	holder = settings
	for _, k := range f.keys {
		next, ok := holder[k].(map[string]any)
		if !ok {
			if holder[k] != nil {
				return nil, nil, nil, fmt.Errorf("%s is not an object", k)
			}
			next = map[string]any{}
			holder[k] = next
		}
		holder = next
	}
	allow, ok := holder["allow"].([]any)
	if !ok && holder["allow"] != nil {
		return nil, nil, nil, errors.New("allow is not a list")
	}
	return settings, holder, allow, nil
}

// write は、設定を一時ファイルに書いてから置き換える（アプリが書きかけを読まないように）。前からあるファイルの権限を保ち、シンボリックリンクなら先を置き換える
func (f AllowFile) write(settings map[string]any) error {
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(settings); err != nil {
		return err
	}
	path, mode := f.Path, os.FileMode(0o600)
	if real, err := filepath.EvalSymlinks(path); err == nil {
		path = real
		if st, err := os.Stat(path); err == nil {
			mode = st.Mode().Perm()
		}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".matomezu-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(out.Bytes())
	if err = errors.Join(err, tmp.Close()); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), mode); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
