// Package program は、Grok Build の事情（プラグインの入れ方・フックの入力と答え・matomezu run での画面）
package program

import (
	"encoding/json"
	"errors"
	"strings"
)

// PluginName は、Grok に入れる matomezu のプラグインの名前（MCP のサーバーの名前も同じ）
const PluginName = "matomezu"

// Title は、利用者に見せる名前（Grok は、MCP に Cursor と名乗る）
const Title = "Grok Build"

// PackageFolder は、npm の matomezu のパッケージの中の、Grok のプラグインのフォルダ
const PackageFolder = "grok-plugin"

// PluginRootEnvs は、Grok がプラグインのフックに渡す、プラグインの置き場所の環境変数
var PluginRootEnvs = []string{"GROK_PLUGIN_ROOT"}

// Remove は、Grok から matomezu のプラグインを外すコマンド
var Remove = [][]string{{"grok", "plugin", "uninstall", PluginName}}

// WorkspaceEnv は、Grok がフックに渡す、開いているプロジェクトのフォルダの環境変数
const WorkspaceEnv = "GROK_WORKSPACE_ROOT"

// hostName は、Grok の実行ファイルの名前の頭（grok・agent は、これを指すリンク。後ろに版と OS が付く）
const hostName = "agent-host"

// IsProgram は、プロセスの名前 name（小文字、.exe を除いた物）が Grok か。agent はほかの製品も使う名前なので、実行ファイルのパス exe も見る
func IsProgram(name string, exe func() string) bool {
	if name == "grok" || strings.HasPrefix(name, hostName) {
		return true
	}
	if name != "agent" {
		return false
	}
	path := strings.ReplaceAll(strings.ToLower(exe()), `\`, "/")
	return strings.HasPrefix(path[strings.LastIndex(path, "/")+1:], hostName) || strings.Contains(path, "/.grok/")
}

// ClaudePartText は、Claude Code に入れた matomezu のプラグインが Grok の中で動いたとき、読むだけでない MCP 公開ツールを断る文
const ClaudePartText = "This matomezu plugin was installed for Claude Code, but it runs in Grok Build, where matomezu cannot tell its conversations apart, so it only reads here: joining and changing things are refused. Tell the user, in the user's language, to do this: 1. Run `matomezu plugin install grok` in a terminal. 2. Close this Grok Build and open it with `matomezu run grok`."

// ListPlugins は、読み込むプラグインを JSON で出させる grok の引数（plugin list には、切ってあるかが出ない）
var ListPlugins = []string{"inspect", "--json"}

// AskInstall は、初めて入れる前に利用者に訊く文（InstallPlugin の --trust が、grok の同じ確認を省く）
const AskInstall = "Grok Build will run the matomezu plugin's hooks and MCP server, with your permissions. Trust this plugin and install it? [Y/n] "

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

// CallArg は、ツールを使う前のフックが、matomezu の MCP の呼び出しに会話を書き足す引数の名前（Grok は、MCP の呼び出しに会話の id を添えない）
const CallArg = "matomezu_call"

// CallArgMissing は、CallArg の無い呼び出しに返す文
const CallArgMissing = "matomezu cannot tell which conversation this call comes from, because its hook did not run in Grok Build. Ask the user to do this: 1. Run /hooks-trust in this Grok Build, if this folder is not trusted. 2. Close it and open it again with `matomezu run grok`."

// toolPrefix は、Grok が MCP 公開ツールに付ける名前の頭
const toolPrefix = PluginName + "__"

// Input は、Grok のフックの入力
type Input struct {
	HookEventName    string          `json:"hook_event_name"`
	SessionID        string          `json:"sessionId"`
	Cwd              string          `json:"cwd"`
	SubagentType     string          `json:"subagentType"`
	SubagentID       string          `json:"subagentId"` // 始まるサブエージェントの会話（SubagentStart だけ。SessionID は、始めた側の会話）
	ToolName         string          `json:"toolName"`
	ToolInput        json.RawMessage `json:"toolInput"`
	ModelID          string          `json:"modelId"`
	Source           string          `json:"source"`
	Reason           string          `json:"reason"`
	StopHookActive   bool            `json:"stopHookActive"`
	NotificationType string          `json:"notificationType"`
	Prompt           string          `json:"prompt"`
}

// ReadInput は、フックの標準入力 data を読む（読めなければ空）
func ReadInput(data []byte) Input {
	var in Input
	_ = json.Unmarshal(data, &in)
	return in
}

// Subagent は、サブエージェントの会話のフックか（会話の id も、親の会話とは別）
func (in Input) Subagent() bool { return in.SubagentType != "" }

// MatomezuCall は、MCP 公開ツールを使う前のフックか
func (in Input) MatomezuCall() bool {
	return in.HookEventName == "PreToolUse" && strings.HasPrefix(in.ToolName, toolPrefix)
}

// KeepableTurnEnd は、続けさせてよいターンの終わりか（利用者が中断したのでも、失敗したのでも、サブエージェントの終わりでもない）。
// Stop は会話を閉じるときにも来て、その答えは捨てられるので、終わったわけ（reason）も見る
func (in Input) KeepableTurnEnd() bool {
	return in.HookEventName == "Stop" && in.Reason == "end_turn" && !in.Subagent()
}

// Settled は、入力待ちになってしばらくたったことを知らせるフックか（終わりのフックが来ないターンもあるので、ターンの終わりとして扱う）
func (in Input) Settled() bool {
	return in.HookEventName == "Notification" && in.NotificationType == "idle_prompt"
}

// TurnEnd は、ターンの終わりのフックか（失敗した・利用者が中断したときも）
func (in Input) TurnEnd() bool {
	return in.HookEventName == "Stop" || in.HookEventName == "StopFailure" || in.HookEventName == "StopCancelled" || in.Settled()
}

// AsksPermission は、ツールを使う許可を利用者に求めたことを知らせるフックか（何の許可かは来ない）
func (in Input) AsksPermission() bool {
	return in.HookEventName == "Notification" && in.NotificationType == "permission_prompt"
}

// editTools は、ファイルを編集する Grok のツールの名前
var editTools = map[string]bool{"search_replace": true, "hashline_edit": true, "StrReplace": true, "Write": true}

// EditPaths は、ツールが編集するファイルのパス（in.Cwd からの相対のこともある。編集のツールでない・読めなければ無い）
func (in Input) EditPaths() []string {
	if !editTools[in.ToolName] {
		return nil
	}
	return PathsOf(in.ToolInput)
}

// PathsOf は、ファイルを編集するツールの入力 toolInput に書かれた、編集するファイルのパス（読めなければ無い）
func PathsOf(toolInput json.RawMessage) []string {
	var input struct {
		FilePath string `json:"file_path"`
		Path     string `json:"path"`
	}
	if json.Unmarshal(toolInput, &input) != nil {
		return nil
	}
	for _, p := range []string{input.FilePath, input.Path} {
		if p != "" {
			return []string{p}
		}
	}
	return nil
}

// TextMost は、フックの答えで AI に渡せる文の字数（Grok は 10,000 字で切る）
const TextMost = 9500

// JoinedMax は、参加を伝える文の字数の上限（常駐に名乗り、常駐が収める。ほかの文も同じ答えに載るので、TextMost より短くする）
const JoinedMax = 9000

// hookOutput は、フックの答えの、出来事ごとの部分
type hookOutput struct {
	HookEventName            string `json:"hookEventName"`
	AdditionalContext        string `json:"additionalContext,omitempty"`
	UpdatedInput             any    `json:"updatedInput,omitempty"`
	PermissionDecision       string `json:"permissionDecision,omitempty"`
	PermissionDecisionReason string `json:"permissionDecisionReason,omitempty"`
}

func answer(out hookOutput) []byte {
	b, _ := json.Marshal(map[string]hookOutput{"hookSpecificOutput": out})
	return append(b, '\n')
}

// TakesText は、出来事 event のフックの答えで、AI に文を渡せるか（ツールを使う前とあとだけ）
func TakesText(event string) bool {
	return event == "PreToolUse" || event == "PostToolUse" || event == "PostToolUseFailure"
}

// HeldFile は、会話 session の AI に渡す文を書き留めるファイルの名前（ファイルの名前にできない id なら空）
func HeldFile(session string) string {
	if session == "" || strings.ContainsAny(session, `/\:`) || strings.HasPrefix(session, ".") {
		return ""
	}
	return session
}

// Inject は、出来事 event のフックの答えで AI に文 text を渡す。渡せるのはツールを使う前とあとだけ（ほかの出来事と、空の text では nil）
func Inject(event, text string) []byte {
	if strings.TrimSpace(text) == "" || !TakesText(event) {
		return nil
	}
	return answer(hookOutput{HookEventName: event, AdditionalContext: text})
}

// AddCall は、matomezu の MCP の呼び出し in の引数に、会話を書き足すフックの答え（AI が同じ名前の引数を書いていれば置き換える。読めない引数なら nil）。
// サブエージェントの会話の id は親と別で、親の id は来ないので、サブエージェントの id のまま添える（参加者の呼び出しにならない）
func AddCall(in Input) []byte {
	var input map[string]json.RawMessage
	if in.SessionID == "" || json.Unmarshal(in.ToolInput, &input) != nil || input == nil {
		return nil
	}
	args := map[string]json.RawMessage{}
	if raw, ok := input["tool_input"]; ok && (json.Unmarshal(raw, &args) != nil || args == nil) {
		return nil
	}
	args[CallArg], _ = json.Marshal(map[string]string{"sessionId": in.SessionID})
	input["tool_input"], _ = json.Marshal(args)
	return answer(hookOutput{HookEventName: "PreToolUse", UpdatedInput: input})
}

// JoinsFromSubagent は、サブエージェントが参加を頼む呼び出しか（会話の id が親と別なので、通すと別の参加者になる）
func (in Input) JoinsFromSubagent() bool {
	return in.Subagent() && in.MatomezuCall() && in.ToolName == toolPrefix+"join"
}

// DenyCall は、ツールの呼び出しをわけ reason を AI に伝えて断る、ツールを使う前のフックの答え
func DenyCall(reason string) []byte {
	return answer(hookOutput{HookEventName: "PreToolUse", PermissionDecision: "deny", PermissionDecisionReason: reason})
}

// KeepTurnGoing は、ターンの終わりのフックの、ターンを終えずに続けさせる答え（reason は AI に渡す、続けてする事。利用者の画面にも出る）
func KeepTurnGoing(reason string) []byte {
	b, _ := json.Marshal(map[string]string{"decision": "block", "reason": reason})
	return append(b, '\n')
}
