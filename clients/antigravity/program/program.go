// Package program は、Antigravity CLI（コマンド agy）のプラグインの入れ方・外し方と、プラグインが matomezu を起動するときの、
// Antigravity の事情（matomezu antigravity の中身のうち、Antigravity に依る所）。
//
// Antigravity は、フックの command を Unix では sh -c、Windows では cmd /c で動かし、Windows 用の行を別に書けない。
// sh と cmd の両方で動く、matomezu が PATH に無いことを確かめる書き方が無いので、フックは matomezu を見つけられないときの文を出さない
// （Antigravity は、動かせなかったフックを記録して先へ進む）。
// Antigravity は、プラグインを入れるときにフォルダを写す。入れた元のフォルダを読める所は見つかっておらず、MCP のプロセスには PLUGIN_ROOT も渡らない。
// そのため、開発の常駐へつなぐかは、入れた元でなく、開いているフォルダと matomezu の実行ファイルで決める（cmd/matomezu の agyDevRoot）
package program

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// PluginName は、Antigravity に入れる matomezu のプラグインの名前（plugin.json の name）
const PluginName = "matomezu"

// PackageFolder は、npm の matomezu のパッケージの中の、このプラグインのフォルダ（scripts/npm-pack.ts が置く）
const PackageFolder = "antigravity-plugin"

// ManifestDir は、プラグインのフォルダの中の plugin.json のあるフォルダ（プラグインのフォルダの直下）
const ManifestDir = ""

// PluginRootEnvs は、Antigravity がプラグインのフックに渡す、プラグインの場所の環境変数（MCP のプロセスには渡さない）
var PluginRootEnvs = []string{"PLUGIN_ROOT"}

// MetaSession は、Antigravity が MCP のツールの呼び出しの _meta に添える会話の id の置き場所（matomezu mcp --meta-session の値。JSON Pointer）。
// サブエージェントからの呼び出しも親の会話の参加者として数えるので、一番上の会話の id を読む
var MetaSession = []string{"/antigravity.google~1root_conversation_id"}

// MetaOwnSession は、呼び出した会話自身の id の置き場所（サブエージェントの呼び出しなら、MetaSession の id と違う）
const MetaOwnSession = "/antigravity.google~1conversation_id"

// SessionEndsWith は、mcp --session-ends-with の値: セッションと同じだけ生きるプロセス。matomezu が親をたどって当たったプロセス（名前 name は小文字、.exe を除いた物）が
// CLI の本体（agy）なら、CLIプロンプトの会話を 1 つずつ持つ（/clear・/new で替わる）ので program。デスクトップ版はハブがいくつもの会話を持つので、ほかの名前は名乗らない（空）
func SessionEndsWith(name string) string {
	if IsCLI(name) {
		return "program"
	}
	return ""
}

// Remove は、Antigravity から matomezu のプラグインを外すコマンド
var Remove = [][]string{
	{"agy", "plugin", "uninstall", PluginName},
}

// ListPlugins は、入っているプラグインの一覧を JSON で出させる agy の引数
var ListPlugins = []string{"plugin", "list", "--json"}

// InstallPlugin は、フォルダ dir のプラグインを入れる agy の引数（入っている物は、その中身に替わる）
func InstallPlugin(dir string) []string {
	return []string{"plugin", "install", dir}
}

// SetEnabledArgs は、matomezu のプラグインを有効・無効にする agy の引数
func SetEnabledArgs(enabled bool) []string {
	if enabled {
		return []string{"plugin", "enable", PluginName}
	}
	return []string{"plugin", "disable", PluginName}
}

// PluginStatus は、agy plugin list --json の出力 data から、matomezu のプラグインの版と有効・無効を読む（無ければ版が空）。
// 出力の形は決まっていないので、どの深さでも、名前が matomezu の物（name か、id が matomezu か matomezu@...）を探す。
// 有効・無効が書かれていなければ有効とする。一覧から版を読めなければ、入れたプラグインのフォルダの plugin.json の版を読み、有効とする
func PluginStatus(data []byte) (version string, enabled bool, err error) {
	var v any
	if json.Unmarshal(data, &v) == nil {
		if p := findPlugin(v); p != nil {
			version, _ = p["version"].(string)
			enabled = true
			if e, ok := p["enabled"].(bool); ok {
				enabled = e
			} else if d, ok := p["disabled"].(bool); ok {
				enabled = !d
			}
		}
	}
	if version == "" {
		if version = installedVersion(); version != "" {
			enabled = true
		}
	}
	return version, enabled, nil
}

// installedVersion は、置いてあるプラグインのフォルダの plugin.json の版（無ければ空）
func installedVersion() string {
	h, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return pluginVersion(filepath.Join(Files{Home: h}.plugin(), manifestFile))
}

// pluginVersion は、plugin.json のファイル path の版（読めなければ空）
func pluginVersion(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	var m struct {
		Version string `json:"version"`
	}
	_ = json.Unmarshal(b, &m)
	return m.Version
}

// findPlugin は、JSON の値 v の中の、matomezu のプラグインを表すオブジェクト（無ければ nil）
func findPlugin(v any) map[string]any {
	switch v := v.(type) {
	case map[string]any:
		for _, key := range []string{"name", "id", "pluginId"} {
			if s, ok := v[key].(string); ok && (s == PluginName || strings.HasPrefix(s, PluginName+"@")) {
				return v
			}
		}
		for key, child := range v {
			if key == PluginName {
				if m, ok := child.(map[string]any); ok {
					return m
				}
			}
			if p := findPlugin(child); p != nil {
				return p
			}
		}
	case []any:
		for _, child := range v {
			if p := findPlugin(child); p != nil {
				return p
			}
		}
	}
	return nil
}

// フックのイベント名（hooks.json の鍵と、入力の hookEventName）
const (
	SessionStartName  = "SessionStart"
	PreInvocationName = "PreInvocation"
	PostToolUseName   = "PostToolUse"
	StopName          = "Stop"
)

// Input は、Antigravity のフックの標準入力の JSON のうち、使う所
type Input struct {
	HookEventName         string   `json:"hookEventName"`
	ConversationID        string   `json:"conversationId"`
	RootConversationID    string   `json:"rootConversationId"` // サブエージェントの会話なら、それを始めた一番上の会話の id
	TranscriptPath        string   `json:"transcriptPath"`     // 会話の記録（jsonl）
	ArtifactDirectoryPath string   `json:"artifactDirectoryPath"`
	ModelName             string   `json:"modelName"`
	Cwd                   string   `json:"cwd"`
	WorkspacePaths        []string `json:"workspacePaths"`
	LastUserInput         string   `json:"lastUserInput"`
	// InvocationNum は、PreInvocation の、そのターンのモデルの呼び出しの番号（0 がターンの頭）
	InvocationNum int `json:"invocationNum"`
	// ToolCall は、PostToolUse の、使い終えたツールの呼び出し
	ToolCall struct {
		ID   string          `json:"id"`
		Name string          `json:"name"`
		Args json.RawMessage `json:"args"`
	} `json:"toolCall"`
	// TerminationReason・FullyIdle・ContinuationActive は、Stop の、ターンが終わった訳・会話が全部止まったか・フックが続けさせた続きのターンか
	TerminationReason  string `json:"terminationReason"`
	FullyIdle          bool   `json:"fullyIdle"`
	ContinuationActive bool   `json:"continuationActive"`
}

// ReadInput は、フックの標準入力の JSON（読めなければゼロ値）
func ReadInput(data []byte) Input {
	var in Input
	_ = json.Unmarshal(data, &in)
	return in
}

// Session は、matomezu に名乗る会話の id（一番上の会話の id。無ければ会話の id）
func (in Input) Session() string {
	if in.RootConversationID != "" {
		return in.RootConversationID
	}
	return in.ConversationID
}

// Subagent は、サブエージェントの会話のフックか（会話の id が一番上の会話の id と違う）
func (in Input) Subagent() bool {
	return in.RootConversationID != "" && in.ConversationID != "" && in.ConversationID != in.RootConversationID
}

// TurnStart は、ターンの頭のモデルの呼び出しの前（PreInvocation の invocationNum が 0）か
func (in Input) TurnStart() bool {
	return in.HookEventName == PreInvocationName && in.InvocationNum == 0
}

// CompactTurnStart は、会話のコンパクトのコマンドで始まったターンの頭か（コマンドは利用者の発言として届く。matomezu が送った物も、利用者が打った物も同じ）
func (in Input) CompactTurnStart() bool {
	return in.TurnStart() && strings.TrimSpace(in.LastUserInput) == CompactCommand
}

// noToolCall は、ターンの終わりの訳のうち、モデルがツールを呼ばずに答え終えた物（利用者が中断した物は USER_CANCELED）
const noToolCall = "NO_TOOL_CALL"

// KeepableTurnEnd は、続けさせてよいターンの終わりか（モデルが答え終え、会話が全部止まった。利用者が中断したのでない）
func (in Input) KeepableTurnEnd() bool {
	return in.HookEventName == StopName && in.TerminationReason == noToolCall && in.FullyIdle
}

// Empty は、何も足さないフックの答え（Antigravity は、フックの出力を知らない項目ごと捨てるので、項目の無い JSON を出す）
var Empty = []byte("{}\n")

// Inject は、会話に文 text を足すフックの答え（SessionStart・PreInvocation・PostInvocation が受ける。text が空なら Empty）
func Inject(text string) []byte {
	if strings.TrimSpace(text) == "" {
		return Empty
	}
	type systemMessage struct {
		SystemMessage string `json:"systemMessage"`
	}
	type step struct {
		SystemMessage systemMessage `json:"systemMessage"`
	}
	b, _ := json.Marshal(struct {
		InjectSteps []step `json:"injectSteps"`
	}{[]step{{systemMessage{text}}}})
	return append(b, '\n')
}

// KeepTurnGoing は、ターンの終わりのフック（Stop）の、ターンを終えずに続けさせる答え（reason は AI に渡す、続けてする事）
func KeepTurnGoing(reason string) []byte {
	b, _ := json.Marshal(map[string]string{"decision": "continue", "reason": reason})
	return append(b, '\n')
}

// efforts は、Antigravity のモデルの名前の末尾に付く effort（gemini-4-neon-high の high）
var efforts = []string{"low", "medium", "high", "xhigh"}

// SplitModel は、フックが知らせたモデルの名前 name を、モデルと effort に分ける（末尾が知っている effort でなければ、名前をそのまま残し effort は空）
func SplitModel(name string) (model, effort string) {
	if i := strings.LastIndex(name, "-"); i > 0 && slices.Contains(efforts, name[i+1:]) {
		return name[:i], name[i+1:]
	}
	return name, ""
}

// modelFile は、会話の成果物のフォルダの中の、matomezu に知らせた会話のモデル（effort を分ける前の名前）を書き留めるファイル
const modelFile = ".matomezu-model"

// ModelChanged は、会話の成果物のフォルダ dir に書き留めたモデルが model と違うか（書き留めた物が無ければ違うとする。dir か model が空なら偽）
func ModelChanged(dir, model string) bool {
	if dir == "" || model == "" {
		return false
	}
	b, err := os.ReadFile(filepath.Join(dir, modelFile))
	return err != nil || string(b) != model
}

// RememberModel は、matomezu に知らせた会話のモデル model を、会話の成果物のフォルダ dir に書き留める（dir か model が空なら何もしない）
func RememberModel(dir, model string) {
	if dir == "" || model == "" {
		return
	}
	_ = os.WriteFile(filepath.Join(dir, modelFile), []byte(model), 0o600)
}

// ReadDesktopModel は、デスクトップ版の会話 convID の成果物フォルダに書き留めたモデル名を返す（無ければ空）。
// ANTIGRAVITY_APP_DATA_DIR があればその下の brain/<convID>、無ければ ~/.gemini/antigravity/brain/<convID> を読む
func ReadDesktopModel(getenv func(string) string, homeDir, convID string) string {
	if convID == "" || strings.ContainsAny(convID, `/\`) || convID == "." || convID == ".." {
		return ""
	}
	base := ""
	if getenv != nil {
		base = getenv("ANTIGRAVITY_APP_DATA_DIR")
	}
	if base == "" {
		if homeDir == "" {
			return ""
		}
		base = filepath.Join(homeDir, ".gemini", "antigravity")
	}
	b, err := os.ReadFile(filepath.Join(base, "brain", convID, modelFile))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

// HandWrittenServers は、Antigravity の MCP の設定 data（~/.gemini/config/mcp_config.json）で、matomezu を起動する手書きの項目の名前（名前の順。読めなければ無し）。
// プラグインの MCP と同じツールが二重に出るので、利用者に消してもらう
func HandWrittenServers(data []byte) []string {
	var config struct {
		MCPServers map[string]struct {
			Command string `json:"command"`
		} `json:"mcpServers"`
	}
	if json.Unmarshal(data, &config) != nil {
		return nil
	}
	var names []string
	for name, s := range config.MCPServers {
		command := s.Command[strings.LastIndexAny(s.Command, `/\`)+1:] // Windows の場所も、どの OS でも読む
		base := strings.TrimSuffix(strings.ToLower(command), ".exe")
		if base == "matomezu" {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	return names
}

// HandWrittenNote は、利用者の MCP の設定に matomezu を起動する手書きの項目があれば、それを消すよう伝える文（無ければ空）
func HandWrittenNote() string {
	h, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	path := filepath.Join(configDir(h), "mcp_config.json")
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	names := HandWrittenServers(data)
	if len(names) == 0 {
		return ""
	}
	return fmt.Sprintf("%s also starts matomezu (%s), so its tools appear twice. Remove that entry from it unless you need it.", path, strings.Join(names, ", "))
}
