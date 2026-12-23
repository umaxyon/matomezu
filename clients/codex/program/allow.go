package program

import (
	"encoding/json"
	"fmt"
)

// matomezu の MCP 公開ツールを、Codex が利用者に聞かずに呼ぶ設定（config.toml の plugins."matomezu@matomezu".mcp_servers.matomezu）。
// 書くのは matomezu の MCP の分だけ。codex plugin remove が、プラグインの設定ごと消す（Codex 0.179.0 で確かめた）

// serverName は、プラグインの .mcp.json に書いた MCP サーバーの名前
const serverName = "matomezu"

// approvalKey は、ツールごとに決めていないときの許可の形のキー
const approvalKey = "default_tools_approval_mode"

const (
	// AllowAsk は、許可を設定に書いてよいかを訊く文（端末のときだけ）
	AllowAsk = "Codex may ask before calls of matomezu's tools. Let it call matomezu's tools without asking (this adds the permission to your Codex settings)? [Y/n] "
	// AllowedText は、許可を書いたこと
	AllowedText = "Codex calls matomezu's tools without asking now (in new conversations)."
	// AllowFixText は、書かなかった・書けなかったときの直し方
	AllowFixText = "Codex may ask before calls of matomezu's tools: choose the answer that does not ask again there, or run matomezu plugin install codex again in a terminal."
)

// ReadConfigParams は、今の設定を読む config/read の引数
func ReadConfigParams() map[string]any { return map[string]any{"includeLayers": false} }

// ToolsApprovalSet は、config/read の答え config に、matomezu の MCP 公開ツールの許可の形が決めてあるか（利用者が別の形を選んでいても、決めてあると数える）
func ToolsApprovalSet(config []byte) (bool, error) {
	var got struct {
		Config *struct {
			Plugins map[string]struct {
				Servers map[string]map[string]json.RawMessage `json:"mcp_servers"`
			} `json:"plugins"`
		} `json:"config"`
	}
	if err := json.Unmarshal(config, &got); err != nil {
		return false, fmt.Errorf("config/read: %w", err)
	}
	if got.Config == nil {
		return false, fmt.Errorf("config/read answered no config")
	}
	mode := got.Config.Plugins[PluginID].Servers[serverName][approvalKey]
	return len(mode) > 0 && string(mode) != "null", nil
}

// AllowToolsParams は、matomezu の MCP 公開ツールを聞かずに呼ぶと設定に書く config/batchWrite の引数
func AllowToolsParams() map[string]any {
	return map[string]any{
		"edits": []map[string]any{{
			"keyPath":       fmt.Sprintf("plugins.%q.mcp_servers.%s.%s", PluginID, serverName, approvalKey),
			"value":         "approve",
			"mergeStrategy": "upsert",
		}},
		"reloadUserConfig": true,
	}
}
