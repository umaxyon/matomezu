// Package desktop は、Grok Build のアプリ（デスクトップ版）の事情: フックの入力と答えの形、フックを書くファイル、プラグインの置き場。
// 端末の Grok とは、フックの形も、起こす知らせの渡し方も違う（アプリは Cursor の形のフックを読む）
package desktop

import (
	"bytes"
	"encoding/json"
	"regexp"
	"runtime"
	"slices"
	"strings"
)

// mcpClientPrefix は、アプリが MCP の initialize で名乗る名前の頭（Cursor と cursor-vscode。大文字と小文字は分けない）
const mcpClientPrefix = "cursor"

// ConversationEnv は、AI が動かすシェルのコマンドに、アプリが会話の id を入れる環境変数
const ConversationEnv = "CURSOR_CONVERSATION_ID"

// WatchCommand は、AI が裏で動かしたままにする、起こす知らせを受けるコマンド
const WatchCommand = "matomezu grok desktop watch"

// WatchArgs は、MCP が立てる、起こす知らせを待つ watch のコマンドの、matomezu の実行ファイルに続く引数（立てる側が --host を足す）
var WatchArgs = []string{"grok", "desktop", "watch"}

// WatchHow は、WatchCommand の動かし方（アプリのシェルのツールの引数の名前で書く）。
// 会話のフォルダが WSL の中だと、アプリは作業フォルダを読み違えてコマンドを動かさないので、利用者のホームのフォルダ home（分からなければ空）で動かさせる
func WatchHow(home string) string {
	how := "as a background shell command, with notify_on_output on the pattern ^matomezu:"
	if home != "" {
		how += " and working_directory " + home
	}
	return how
}

// WatchMost は、1 本の WatchCommand が起こす回数の上限（アプリは、コマンド 1 本の出力の知らせを 100 回で止める）
const WatchMost = 90

// ClaudePart は、Claude Code に入れた matomezu のプラグインの MCP が、client と名乗る物につながれたとき、読むだけでないツールを断る文（アプリでなければ空）
func ClaudePart(client string) string {
	if strings.HasPrefix(strings.ToLower(client), mcpClientPrefix) {
		return claudePartText
	}
	return ""
}

// claudePartText は、Claude Code に入れた matomezu のプラグインをアプリが動かしたとき、読むだけでない MCP 公開ツールを断る文
const claudePartText = "This matomezu plugin was installed for Claude Code, but it runs in the Grok Build app, where matomezu cannot tell its conversations apart, so it only reads here: joining and changing things are refused. If the MCP server matomezu-app is there, use its tools instead. If not, tell the user, in the user's language, to do this: 1. Run `matomezu plugin install grok` in a terminal and answer yes for the app. 2. Close the Grok Build app and open it again."

// CallArg は、フックが会話を書き足す、MCP 公開ツールの引数の名前
const CallArg = "matomezu_call"

// CallArgMissing は、会話の書き足されていない呼び出しに返す文
const CallArgMissing = "matomezu cannot tell which conversation this call comes from, because its hook did not run in the Grok Build app. Ask the user to do this: 1. Run `matomezu plugin install grok` in a terminal. 2. Close the Grok Build app and open it again."

// mcpTool は、フックに来る MCP のツールの名前の頭（どのサーバーの物かは来ない）
const mcpTool = "MCP:"

// Input は、アプリのフックの入力
type Input struct {
	Event          string          `json:"hook_event_name"`
	ConversationID string          `json:"conversation_id"`
	GenerationID   string          `json:"generation_id"`
	Model          string          `json:"model"`
	Prompt         string          `json:"prompt"`
	ToolName       string          `json:"tool_name"`
	ToolInput      json.RawMessage `json:"tool_input"`
	Cwd            string          `json:"cwd"`
	WorkspaceRoots []string        `json:"workspace_roots"`
	Status         string          `json:"status"`
	LoopCount      int             `json:"loop_count"`
}

// ReadInput は、フックの標準入力 data を読む（読めなければ空）
func ReadInput(data []byte) Input { return readInput(runtime.GOOS, data) }

func readInput(system string, data []byte) Input {
	if system == "windows" {
		data = undoubleQuotes(data)
	}
	var in Input
	_ = json.Unmarshal(data, &in)
	return in
}

var quoteRuns = regexp.MustCompile(`'+`)

// undoubleQuotes は、Windows のアプリが 2 倍に増やした ' を元に戻す。アプリ（3.36.4）は、入力を PowerShell の @'…'@ で渡すとき、
// その中では元に戻らないのに ' を 2 つに増やす。奇数の並びが 1 つでもあれば、増やされていないので変えない。
// 増やさないアプリから、偶数の並びだけの入力が来ると、見分けられずに縮む
func undoubleQuotes(data []byte) []byte {
	for _, run := range quoteRuns.FindAll(data, -1) {
		if len(run)%2 != 0 {
			return data
		}
	}
	return bytes.ReplaceAll(data, []byte("''"), []byte("'"))
}

// ModelName は、会話のモデル（ツールのフックには headless と来て、分からない）
func (in Input) ModelName() string {
	if in.Model == "headless" {
		return ""
	}
	return in.Model
}

// Folder は、会話が開いているフォルダ（分からなければ空）
func (in Input) Folder() string {
	if in.Cwd != "" || len(in.WorkspaceRoots) == 0 {
		return in.Cwd
	}
	return in.WorkspaceRoots[0]
}

// Completed は、続けさせてよいターンの終わりか（利用者が中断したのでも、失敗したのでもない）
func (in Input) Completed() bool { return in.Event == "stop" && in.Status == "completed" }

// Kept は、フックの答えで続けさせたターンの終わりか
func (in Input) Kept() bool { return in.LoopCount > 0 }

// MatomezuCall は、matomezu の MCP 公開ツールの呼び出しか。ツールの名前だけではほかの MCP と見分けられないので、
// 名前が matomezu のツール tools のどれかで、入力の形に出した CallArg があるかで見る
func (in Input) MatomezuCall(tools []string) bool {
	if name, ok := strings.CutPrefix(in.ToolName, mcpTool); !ok || !slices.Contains(tools, name) {
		return false
	}
	var args map[string]json.RawMessage
	if json.Unmarshal(in.ToolInput, &args) != nil {
		return false
	}
	_, ok := args[CallArg]
	return ok
}

// Joins は、matomezu の呼び出し in が、参加を頼む物か
func (in Input) Joins() bool { return in.ToolName == mcpTool+"join" }

// ParentOfTool は、サブエージェントのツールのフックなら、始めた側の会話（会話自身のツールのフックでは空）。
// ツールのフックの generation_id には、サブエージェントの中では始めた側の会話の id が、ほかでは会話自身の id かターンの id が来る。
// ターンの id と見分けられないので、known で会話と分かる物だけを答える
func (in Input) ParentOfTool(known func(id string) bool) string {
	if in.GenerationID == "" || in.GenerationID == in.ConversationID || !known(in.GenerationID) {
		return ""
	}
	return in.GenerationID
}

// editTools は、ファイルを編集するアプリのツールの名前
var editTools = map[string]bool{"Write": true, "StrReplace": true, "Edit": true, "MultiEdit": true}

// EditPaths は、ツールが編集するファイルのパス（編集のツールでない・読めなければ無い）
func (in Input) EditPaths() []string {
	if !editTools[in.ToolName] {
		return nil
	}
	var input struct {
		FilePath string `json:"file_path"`
		Path     string `json:"path"`
	}
	if json.Unmarshal(in.ToolInput, &input) != nil {
		return nil
	}
	for _, p := range []string{input.FilePath, input.Path} {
		if p != "" {
			return []string{p}
		}
	}
	return nil
}

func answer(v any) []byte {
	b, _ := json.Marshal(v)
	return append(b, '\n')
}

// Inject は、AI に文 text を渡す答え（空なら nil）
func Inject(text string) []byte {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	return answer(map[string]string{"additional_context": text})
}

// CallOwn は、AddCall が書き足す物のうち、呼び出した会話自身の id の置き場所（サブエージェントの呼び出しだけにある）
const CallOwn = "/own"

// AddCall は、matomezu の MCP の呼び出し in の引数に、会話を書き足す答え（parent は、サブエージェントの呼び出しなら、始めた側の会話。読めない引数なら nil）。
// 許可（permission）は答えない: 呼び出しを許すかは、アプリの設定と利用者が決める
func AddCall(in Input, parent string) []byte {
	var args map[string]json.RawMessage
	if in.ConversationID == "" || json.Unmarshal(in.ToolInput, &args) != nil || args == nil {
		return nil
	}
	call := map[string]string{"sessionId": in.ConversationID}
	if parent != "" {
		call = map[string]string{"sessionId": parent, "own": in.ConversationID}
	}
	args[CallArg], _ = json.Marshal(call)
	return answer(map[string]any{"updated_input": args})
}

// DenyCall は、ツールの呼び出しを、わけ reason を AI に伝えて断る答え
func DenyCall(reason string) []byte {
	return answer(map[string]string{"permission": "deny", "agent_message": reason})
}

// KeepTurnGoing は、ターンの終わりのフックの、文 text で続けさせる答え（利用者の発言の形で画面にも出る）
func KeepTurnGoing(text string) []byte {
	return answer(map[string]string{"followup_message": text})
}
