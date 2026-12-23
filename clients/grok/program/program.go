// Package program は、Grok Build の事情（プラグインの入れ方・フックの入力と答え・matomezu run での画面）
package program

import (
	"encoding/json"
	"errors"
	"strings"
)

// PluginName は、Grok に入れる matomezu のプラグインの名前（MCP のサーバーの名前も同じ）
const PluginName = "matomezu"

// PackageFolder は、npm の matomezu のパッケージの中の、Grok のプラグインのフォルダ
const PackageFolder = "grok"

// PluginRootEnvs は、Grok がプラグインのフックに渡す、プラグインの置き場所の環境変数
var PluginRootEnvs = []string{"GROK_PLUGIN_ROOT"}

// Remove は、Grok から matomezu のプラグインを外すコマンド
var Remove = [][]string{{"grok", "plugin", "uninstall", PluginName}}

// ListPlugins は、読み込むプラグインを JSON で出させる grok の引数（plugin list には、切ってあるかが出ない）
var ListPlugins = []string{"inspect", "--json"}

// InstallPlugin は、フォルダ dir のプラグインを入れる grok の引数
func InstallPlugin(dir string) []string { return []string{"plugin", "install", "--trust", dir} }

// SetEnabledArgs は、プラグインを使う・使わないにする grok の引数
func SetEnabledArgs(enabled bool) []string {
	if enabled {
		return []string{"plugin", "enable", PluginName}
	}
	return []string{"plugin", "disable", PluginName}
}

// installedFolder は、Grok が入れたプラグインを置くフォルダの名前。Grok は Claude Code のプラグインも並べるので、置き場所で見分ける
const installedFolder = "/installed-plugins/"

// PluginPath は、ListPlugins の答え data から、Grok に入れた matomezu のプラグインの置き場所と、使うことになっているかを読む（入っていなければ空）
func PluginPath(data []byte) (path string, enabled bool, err error) {
	var in struct {
		Plugins *[]struct {
			Name    string `json:"name"`
			Path    string `json:"path"`
			Enabled bool   `json:"enabled"`
		} `json:"plugins"`
	}
	if err := json.Unmarshal(data, &in); err != nil {
		return "", false, err
	}
	if in.Plugins == nil {
		return "", false, errors.New("grok inspect --json did not list the plugins")
	}
	for _, p := range *in.Plugins {
		if p.Name == PluginName && strings.Contains(strings.ReplaceAll(p.Path, `\`, "/"), installedFolder) {
			return p.Path, p.Enabled, nil
		}
	}
	return "", false, nil
}

// CallArg は、道具を使う前のフックが、matomezu の MCP の呼び出しに会話を書き足す引数の名前（Grok は、MCP の呼び出しに会話の id を添えない）
const CallArg = "matomezu_call"

// CallArgMissing は、CallArg の無い呼び出しに返す文
const CallArgMissing = "matomezu cannot tell which conversation this call comes from, because its hook did not run in Grok Build. Ask the user to do this: 1. Run /hooks-trust in this Grok Build, if this folder is not trusted. 2. Close it and open it again with `matomezu run grok`."

// toolPrefix は、Grok が matomezu の MCP の道具に付ける名前の頭
const toolPrefix = PluginName + "__"

// Input は、Grok のフックの入力
type Input struct {
	HookEventName    string          `json:"hook_event_name"`
	SessionID        string          `json:"sessionId"`
	Cwd              string          `json:"cwd"`
	SubagentType     string          `json:"subagentType"`
	ToolName         string          `json:"toolName"`
	ToolInput        json.RawMessage `json:"toolInput"`
	ModelID          string          `json:"modelId"`
	Source           string          `json:"source"`
	StopHookActive   bool            `json:"stopHookActive"`
	NotificationType string          `json:"notificationType"`
}

// ReadInput は、フックの標準入力 data を読む（読めなければ空）
func ReadInput(data []byte) Input {
	var in Input
	_ = json.Unmarshal(data, &in)
	return in
}

// Subagent は、サブエージェントの会話のフックか（会話の id も、親の会話とは別）
func (in Input) Subagent() bool { return in.SubagentType != "" }

// MatomezuCall は、matomezu の MCP の道具を使う前のフックか
func (in Input) MatomezuCall() bool {
	return in.HookEventName == "PreToolUse" && strings.HasPrefix(in.ToolName, toolPrefix)
}

// KeepableTurnEnd は、続けさせてよいターンの終わりか（利用者が中断したのでも、失敗したのでも、サブエージェントの終わりでもない）
func (in Input) KeepableTurnEnd() bool { return in.HookEventName == "Stop" && !in.Subagent() }

// AsksPermission は、道具を使う許可を利用者に求めたことを知らせるフックか（何の許可かは来ない）
func (in Input) AsksPermission() bool {
	return in.HookEventName == "Notification" && in.NotificationType == "permission_prompt"
}

// hookOutput は、フックの答えの、出来事ごとの部分
type hookOutput struct {
	HookEventName     string         `json:"hookEventName"`
	AdditionalContext string         `json:"additionalContext,omitempty"`
	UpdatedInput      map[string]any `json:"updatedInput,omitempty"`
}

func answer(out hookOutput) []byte {
	b, _ := json.Marshal(map[string]hookOutput{"hookSpecificOutput": out})
	return append(b, '\n')
}

// Inject は、出来事 event のフックの答えで AI に文 text を渡す。渡せるのは道具を使う前とあとだけ（ほかの出来事と、空の text では nil）
func Inject(event, text string) []byte {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	switch event {
	case "PreToolUse", "PostToolUse", "PostToolUseFailure":
		return answer(hookOutput{HookEventName: event, AdditionalContext: text})
	}
	return nil
}

// AddCall は、matomezu の MCP の呼び出し in の引数に、会話を書き足すフックの答え（AI が同じ名前の引数を書いていれば置き換える。読めない引数なら nil）。
// サブエージェントの会話の id は親と別で、親の id は来ないので、サブエージェントの id のまま添える（参加者の呼び出しにならない）
func AddCall(in Input) []byte {
	var input map[string]any
	if in.SessionID == "" || json.Unmarshal(in.ToolInput, &input) != nil || input == nil {
		return nil
	}
	args, _ := input["tool_input"].(map[string]any)
	if args == nil {
		args = map[string]any{}
	}
	args[CallArg] = map[string]any{"sessionId": in.SessionID}
	input["tool_input"] = args
	return answer(hookOutput{HookEventName: "PreToolUse", UpdatedInput: input})
}

// KeepTurnGoing は、ターンの終わりのフックの、ターンを終えずに続けさせる答え（reason は AI に渡す、続けてする事。利用者の画面にも出る）
func KeepTurnGoing(reason string) []byte {
	b, _ := json.Marshal(map[string]string{"decision": "block", "reason": reason})
	return append(b, '\n')
}
