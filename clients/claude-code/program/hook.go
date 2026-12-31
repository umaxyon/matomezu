package program

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Hooks は、Claude Code のフックの中身と、それが使う口（入口が組み立てる。テストで差し替える）
type Hooks struct {
	agenthook.Ports
	SessionEndsWithProgram func() bool            // 本体が会話と同じだけ生きるか（SessionEndsWith）
	ReadsOnly              func(tool string) bool // MCP 公開ツール tool が読むだけの物か
	// PaneServer は、内蔵ブラウザの知らせを受ける、立っている常駐を引く（無ければ nil）。here は、このマシンで立っているはずか
	PaneServer func() (s *PaneServer, here bool, err error)
}

// Denied は、自動モードがツールの使用を断った事を知らせる（サブエージェントの中の断りは、親の会話が続くので知らせない）
func (h Hooks) Denied(hook agenthook.Input) {
	sendDenied(hook, h.API(aiwire.ToolDeniedPath))
	h.tellPane(hook)
}

// sendDenied は、自動モードがツールの使用を断ったフック hook の中身を常駐に送る
func sendDenied(hook agenthook.Input, api agenthook.API) {
	if api == nil || hook.HookEventName != PermissionDeniedName || hook.SessionID == "" || hook.ToolUseID == "" || hook.AgentID != "" {
		return
	}
	call, ok := PermissionCall(hook.ToolName, hook.ToolInput)
	if !ok {
		call = agenthook.ToolCall(hook.ToolName, hook.ToolInput)
	}
	call.Text, call.Extra = cutText(call.Text), cutText(call.Extra)
	b, err := json.Marshal(aiwire.ToolDenied{SessionID: hook.SessionID, ID: hook.ToolUseID, Call: call, Reason: cutText(hook.Reason)})
	if err != nil {
		return
	}
	_, _ = api(b)
}

// cutText は、見せるだけの文 s を agenthook.PermissionTextMax で切る（切ったら末尾に … を付ける）
func cutText(s string) string {
	if len(s) <= agenthook.PermissionTextMax {
		return s
	}
	return strings.ToValidUTF8(s[:agenthook.PermissionTextMax], "") + "…"
}

// Stop は、ターンの終わりに、作業名を ADE のワークスペースの表示名に書き、コンテキストの量を知らせ、AI がする事が残っていればターンを止めずに続けさせる
func (h Hooks) Stop(out io.Writer, hook agenthook.Input) {
	hook.Host = h.Host()
	h.tellPane(hook)
	h.WorkTitle(hook)
	hook.Effort = &hook.EffortSetting.Level
	h.modelNow(hook)
	hook.LastTools = LastTools(hook.TranscriptPath)
	h.SendContextUse(hook, readContextUse)
	if text := h.HandoffDue(hook); text != "" {
		agenthook.KeepTurnGoing(out, text)
	}
}

// ContextUse は、ツールを使ったあと・許可を求めたとき・割り込まれたときに、コンテキストの量を知らせる。許可を求めたときは、利用者が画面で答えるのを待つ
func (h Hooks) ContextUse(out io.Writer, hook agenthook.Input) {
	hook.Host = h.Host()
	hook.Effort = &hook.EffortSetting.Level
	if hook.HookEventName == InterruptName {
		h.tellPane(hook)
	}
	h.modelNow(hook)
	h.SendContextUse(hook, readContextUse)
	if hook.HookEventName == PermissionRequestName {
		// 待つ間も端末で答えられるので、長く待ってよい（端末で答えたら、常駐が待ちを終える）
		if call, ok := PermissionCall(hook.ToolName, hook.ToolInput); ok {
			ctx, cancel := context.WithTimeout(context.Background(), permissionWait)
			defer cancel()
			agenthook.WaitPermission(ctx, out, hook, call, h.Permission())
		}
	}
}

// permissionWait は、許可を求めたフックが、利用者が画面で答えるのを待つ上限（clients/claude-code/hooks/hooks.json の PermissionRequest の timeout より短く）
const permissionWait = 12*time.Hour - time.Minute

// modelNow は、ツールを使い終えた・ターンが終わったフックの入力にある今のモデルを、effort と一緒に知らせる。
// SessionStart の入力のモデルは、会話のクリアのあとなどに無い（Claude Code 2.1.355 で確かめた）ので、そのままだと前のモデルか、参加を頼んだ AI が名乗ったモデルが残る。
// サブエージェントの中のフックは、親の会話のモデルではないので知らせない
func (h Hooks) modelNow(hook agenthook.Input) {
	if hook.AgentID != "" || (hook.HookEventName != "PostToolUse" && hook.HookEventName != "Stop") {
		return
	}
	h.SendModel(hook)
}

// readContextUse は、Claude Code の会話の記録と設定から、今のコンテキストの量と上限を読む（設定を重ねるプロジェクトは ProjectDirEnv、無ければフックの cwd）
func readContextUse(hook agenthook.Input) aiwire.ContextUse {
	project := os.Getenv(ProjectDirEnv)
	if project == "" {
		project = hook.Cwd
	}
	return ReadContextUse(hook.TranscriptPath, project, ConfigDir(), os.Getenv)
}

// Prompt は、ターンの始まりのフック（refresh はプラグインができるリフレッシュリクエストのやり方、update は会話が読み込んだプラグインが古い事、mismatch は、部品がこの matomezu より新しい事。新しくなければ nil。
// wakesStopped は、起こす知らせが会話に届かないままだと AI に伝える文。無ければ空）
func (h Hooks) Prompt(out io.Writer, hook agenthook.Input, refresh []string, update agenthook.UpdateReport, mismatch *aiwire.PartMismatch, wakesStopped string) {
	hook.Woken = hook.Woken || Woken(hook.Prompt)
	h.AnswerPrompt(out, hook, agenthook.Talk{
		PartMismatch: mismatch,
		Titled:       HookSetsTitle,
		Thread:       ChatThread,
		RefreshModes: refresh,
		Update:       update,
		WakesStopped: wakesStopped,
		JoinedMax:    JoinedMax,
	})
}

// Model は、セッションのモデルとコンテキストの量を知らせる。会話のコンパクトのあとの始まりなら、参加を伝える文を会話に渡し直す（AnswerCompacted）
func (h Hooks) Model(out io.Writer, hook agenthook.Input) {
	hook.Host = h.Host()
	// 開き直してすぐ /clear したときにも、ツールの呼び出しを待たずに元の会話のプロセスが分かるようにする。
	if hook.HookEventName == "SessionStart" && hook.Source == "resume" && hook.AgentID == "" && hook.SessionID != "" && hook.Host != "" && h.SessionEndsWithProgram() {
		if api := h.API(aiwire.OpenedPath); api != nil {
			body, _ := json.Marshal(aiwire.Opened{Host: hook.Host, HostSpace: agenthook.HostSpace(hook.Host), Sessions: []string{hook.SessionID}, EndWithHost: true})
			_, _ = api(body)
		}
	}
	h.SendModel(hook)
	h.SendContextUse(hook, readContextUse)
	h.AnswerCompacted(out, hook, JoinedMax)
}

// Edit は、ファイルを編集するツール（Edit・Write・MultiEdit・NotebookEdit）を使う前に、編集先の worktree を常駐に知らせ、答えの文を AI に渡す
func (h Hooks) Edit(out io.Writer, hook agenthook.Input) {
	hook.Host = h.Host()
	var in struct {
		FilePath     string `json:"file_path"`
		NotebookPath string `json:"notebook_path"`
	}
	_ = json.Unmarshal(hook.ToolInput, &in)
	var paths []string
	for _, p := range []string{in.FilePath, in.NotebookPath} {
		if p != "" {
			paths = append(paths, p)
		}
	}
	if notice := h.WorktreeEditNotice(hook, paths); notice != "" {
		_, _ = out.Write(agenthook.ContextOutput("PreToolUse", notice))
	}
}

// Allow は、matomezu の MCP 公開ツールを使う前のフック: サブエージェントの呼び出しなら常駐に知らせ、読むだけのツールなら、聞かずに使ってよいと答える（ほかのツールには何も言わず、利用者に聞く）
func (h Hooks) Allow(out io.Writer, hook agenthook.Input) {
	name, ok := MatomezuTool(hook.ToolName)
	if !ok {
		return
	}
	h.tellSubagentCall(hook)
	if h.ReadsOnly(name) {
		AllowTool(out, "matomezu tool that only reads")
	}
}

// tellSubagentCall は、サブエージェントが matomezu の MCP 公開ツールを使うところなら、その呼び出しの id を常駐に知らせ、答えを待つ（Claude Code はフックが終わってから MCP を呼ぶ）。
// 親の会話の呼び出しでは常駐を確かめもしない
func (h Hooks) tellSubagentCall(hook agenthook.Input) {
	if hook.AgentID == "" || hook.ToolUseID == "" {
		return
	}
	if api := h.API(aiwire.SubagentCallPath); api != nil {
		b, _ := json.Marshal(aiwire.SubagentCall{ToolUse: hook.ToolUseID, Subagent: hook.AgentID})
		_, _ = api(b)
	}
}

// RefreshModes は、フックを呼ぶプラグインが名乗った、できるリフレッシュリクエストのやり方（ways。無く refreshable なら会話のクリアだけ）。
// 会話のコンパクトは、Claude Code の手のコンパクトが切られていれば外す（CompactDisabled。project は設定を重ねるプロジェクト）
func RefreshModes(ways []string, refreshable bool, project string) []string {
	if len(ways) == 0 && refreshable {
		ways = []string{aiwire.RefreshClear}
	}
	if slices.Contains(ways, aiwire.RefreshCompact) && CompactDisabled(project, ConfigDir(), os.Getenv) {
		ways = slices.DeleteFunc(slices.Clone(ways), func(m string) bool { return m == aiwire.RefreshCompact })
	}
	return ways
}

// ReportUpdate は、会話が読み込んだプラグイン（フックの行の印 loaded）を、今入っているプラグインと比べた知らせ（分からない・古くないなら Fix が空）
func ReportUpdate(loaded Stamps, reloadable bool) agenthook.UpdateReport {
	installed, ok := InstalledStamps(ConfigDir(), os.Getenv(PluginRootEnv))
	if !ok {
		return agenthook.UpdateReport{}
	}
	switch u := CompareStamps(loaded, installed, reloadable); u {
	case UpdateReload, UpdateRestart:
		return agenthook.UpdateReport{Fix: string(u), Installed: installed.Key()}
	default:
		return agenthook.UpdateReport{}
	}
}

// Woken は、話しかけのフックの入力 prompt が、利用者トリガートークでなく裏の知らせ（プラグインの monitor の 1 行・裏で走らせた物の終わりなど）で
// 始まったターンの物か。Claude Code は、そのターンの入力を <task-notification> で包む（フックに --woken を渡せない）
func Woken(prompt string) bool {
	return strings.HasPrefix(strings.TrimSpace(prompt), "<task-notification>")
}
