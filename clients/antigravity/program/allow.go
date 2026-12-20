package program

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
)

// matomezu plugin install antigravity が、利用者に訊いてから Antigravity の設定に書く、matomezu の MCP 公開ツールを呼ぶ許可

// ServerName は、Antigravity が付けるプラグインの MCP のサーバー名（プラグインの名前と、mcp_config.json のサーバーの名前を _ でつないだ物）
const ServerName = PluginName + "_matomezu"

// AllowAsk は、許可を書いてよいかを訊く文（端末のときだけ）
const AllowAsk = "Antigravity asks before each call of a matomezu tool. Let it call matomezu's tools without asking (this writes them in permissions.allow of %s)? [Y/n] "

// AllowedText は、許可を書いたこと
const AllowedText = "Antigravity calls matomezu's tools without asking now."

// AllowFixText は、書かなかったときの直し方
const AllowFixText = "Antigravity asks before each call of a matomezu tool: choose \"always allow\" there, or run matomezu plugin install antigravity again in a terminal."

// SettingsPath は、Antigravity CLI の利用者の設定（permissions を持つ。無ければ空）
func SettingsPath() string {
	h, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(h, ".gemini", "antigravity-cli", "settings.json")
}

// Allows は、MCP 公開ツール tools を呼ぶ許可の項目（permissions.allow の値）
func Allows(tools []string) []string {
	allows := make([]string, 0, len(tools))
	for _, t := range tools {
		allows = append(allows, "mcp("+ServerName+"/"+t+")")
	}
	return allows
}

// MissingAllows は、設定 data（無ければ空）の permissions.allow に無い、許可 allows の項目（設定が読めなければ誤り）
func MissingAllows(data []byte, allows []string) ([]string, error) {
	settings, err := readSettings(data)
	if err != nil {
		return nil, err
	}
	have := allowList(settings)
	var missing []string
	for _, a := range allows {
		if !slices.Contains(have, a) {
			missing = append(missing, a)
		}
	}
	return missing, nil
}

// AddAllows は、設定 data（無ければ空）の permissions.allow に許可 allows を足した設定（ほかの項目はそのまま。設定が読めなければ誤り）
func AddAllows(data []byte, allows []string) ([]byte, error) {
	settings, err := readSettings(data)
	if err != nil {
		return nil, err
	}
	have := allowList(settings)
	for _, a := range allows {
		if !slices.Contains(have, a) {
			have = append(have, a)
		}
	}
	permissions, _ := settings["permissions"].(map[string]any)
	if permissions == nil {
		permissions = map[string]any{}
	}
	permissions["allow"] = have
	settings["permissions"] = permissions
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(settings); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func readSettings(data []byte) (map[string]any, error) {
	settings := map[string]any{}
	if len(bytes.TrimSpace(data)) == 0 {
		return settings, nil
	}
	if err := json.Unmarshal(data, &settings); err != nil {
		return nil, err
	}
	if settings == nil {
		settings = map[string]any{}
	}
	return settings, nil
}

func allowList(settings map[string]any) []string {
	permissions, _ := settings["permissions"].(map[string]any)
	raw, _ := permissions["allow"].([]any)
	var have []string
	for _, a := range raw {
		if s, ok := a.(string); ok {
			have = append(have, s)
		}
	}
	return have
}
