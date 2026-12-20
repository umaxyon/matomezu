package main

// Antigravity のコマンド（matomezu antigravity ...）。AI を問わない部分は clients.go

import (
	"bytes"
	"encoding/json"
	"io"
	"os"

	agyprogram "github.com/umaxyon/matomezu/clients/antigravity/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// antigravityCmd は、Antigravity のプラグインが呼ぶコマンドの組
type antigravityCmd struct {
	MCP  antigravityMCPCmd  `cmd:"" name:"mcp" help:"Serve the MCP tools for Antigravity."`
	Hook antigravityHookCmd `cmd:"" hook:"" help:"Antigravity's hooks (the hook's JSON on stdin; each prints one JSON that Antigravity reads)."`
}

type antigravityMCPCmd struct{}

// Run は、Antigravity の MCP を出す。Antigravity のプロセスは会話をいくつも持つ（/clear のあとも同じプロセス）ので、セッションの終わりを名乗らない
// Antigravity は MCP を、起動したフォルダ（開いているプロジェクト）で立てるので、そこが matomezu のリポジトリなら開発の常駐を使う
func (antigravityMCPCmd) Run() error {
	wd, _ := os.Getwd()
	c := mcpCmd{MetaSession: agyprogram.MetaSession, DevDir: wd, AdeWorkspace: adeWorkspaceName, sessions: true}
	if root := devRoot(wd); root != "" {
		useDev(root)
		c.serverFlags = devServerFlags(root)
	}
	return c.Run()
}

type antigravityHookCmd struct {
	Prompt     antigravityPromptCmd     `cmd:"" help:"PreInvocation: at the first model call of a turn, tell matomezu the user talked, and add the notes that wait for AI; at every call, tell matomezu when the conversation's model changed."`
	Model      antigravityModelCmd      `cmd:"" help:"SessionStart: tell matomezu the conversation's model and how much context it uses."`
	ContextUse antigravityContextUseCmd `cmd:"" name:"context-use" help:"PostToolUse: tell matomezu that a tool was used (prints {})."`
	Stop       antigravityStopCmd       `cmd:"" help:"Stop: write the work title to the display name of the ADE workspace this conversation runs in, if any, tell matomezu the turn ended, and keep the turn going once when the conversation's AI must be told to go on with the work it holds."`
}

// agyHooks は、Antigravity のフックが使う常駐への口（テストで差し替える）
type agyHooks struct {
	api   func(path string) hookAPI   // 常駐の POST path を呼ぶ口（立っていなければ nil を返す）
	notes func(session string) string // 待つアノテーションの文
	ren   func(dir, name string)      // 作業名を ADE のワークスペースの表示名に書く（nil なら書かない）
	part  *aiwire.PartMismatch        // 部品が、それを動かすこの matomezu より新しい事（新しくない・分からないなら nil）
}

// liveAgyHooks は、立っている常駐を使う口
func liveAgyHooks(part *aiwire.PartMismatch) agyHooks {
	return agyHooks{
		api: runningAPI,
		notes: func(session string) string {
			var b bytes.Buffer
			writeAnnotations(&b, session)
			return b.String()
		},
		ren:  renameAdeWorkspace,
		part: part,
	}
}

// agyHookInputEnv は、開発の実行ファイルへ起動し直すフックが、読み終えた入力を子に渡す環境変数
const agyHookInputEnv = "MATOMEZU_AGY_HOOK_INPUT"

// agyHookInputEnvMax は、agyHookInputEnv に入れる入力の字数の上限（環境変数の 1 つの値の上限より小さく。超えたら利用者の最後の発言を外す）
const agyHookInputEnvMax = 64 << 10

// stdinAgyInput は、Antigravity のフックの入力: 起動し直した子なら親が読んだ物、そうでなければ標準入力に来た JSON（端末なら読まない）。
// フックは Antigravity のプラグインのフォルダで立つので、開発の常駐を使うかは、入力の cwd（開いているプロジェクト）で見分ける（起動し直すことがある）
func stdinAgyInput() agyprogram.Input {
	if s := os.Getenv(agyHookInputEnv); s != "" {
		return agyprogram.ReadInput([]byte(s))
	}
	var in agyprogram.Input
	if st, err := os.Stdin.Stat(); err == nil && st.Mode()&os.ModeCharDevice == 0 {
		b, _ := io.ReadAll(io.LimitReader(os.Stdin, 1<<20))
		in = agyprogram.ReadInput(b)
	}
	if root := devRoot(in.Cwd); root != "" {
		b, err := json.Marshal(in)
		if err == nil && len(b) > agyHookInputEnvMax {
			short := in
			short.LastUserInput = ""
			b, err = json.Marshal(short)
		}
		if err == nil {
			_ = os.Setenv(agyHookInputEnv, string(b))
		}
		useDev(root)
	}
	return in
}

// antigravityHookInput は、Antigravity のフックの入力 in を、AI を問わないフックの入力に読み替える。
// 会話は一番上の会話の id で名乗り、サブエージェントの会話なら、その会話の id をサブエージェントの id にする
func antigravityHookInput(in agyprogram.Input) hookInput {
	hook := hookInput{
		SessionID:      in.Session(),
		TranscriptPath: in.TranscriptPath,
		HookEventName:  in.HookEventName,
		Model:          in.ModelName,
		Prompt:         in.LastUserInput,
		ToolName:       in.ToolCall.Name,
		ToolInput:      in.ToolCall.Args,
		Cwd:            in.Cwd,
		StopHookActive: in.ContinuationActive,
	}
	if in.Subagent() {
		hook.AgentID = in.ConversationID
	}
	return hook
}

// prompt は、モデルの呼び出しの前のフック: 会話のモデルが変わっていれば知らせ、ターンの頭の呼び出しなら、待つアノテーションの文を添えてターンの始まりを知らせ、
// 常駐が AI に渡す文を会話に足す答えを返す（サブエージェントの会話のターンは、利用者が話しかけたのでないので知らせない）
func (h agyHooks) prompt(in agyprogram.Input) []byte {
	if in.Subagent() {
		return agyprogram.Empty
	}
	hook := antigravityHookInput(in)
	if agyprogram.ModelChanged(in.ArtifactDirectoryPath, in.ModelName) {
		h.sendModel(hook, in)
	}
	if !in.TurnStart() {
		return agyprogram.Empty
	}
	hook.Rename = h.ren
	hook.PartMismatch = h.part
	var out bytes.Buffer
	talked(&out, hook, h.notes(hook.SessionID), formatSplit, h.api("api/ai/talked"))
	var split talkedSplit
	if json.Unmarshal(out.Bytes(), &split) != nil {
		return agyprogram.Empty
	}
	return agyprogram.Inject(split.ForAI)
}

// model は、会話の始まりのフック: 会話のモデルとコンテキストの量を知らせる（サブエージェントの会話のモデルは知らせない）
func (h agyHooks) model(in agyprogram.Input) []byte {
	if in.Subagent() {
		return agyprogram.Empty
	}
	hook := antigravityHookInput(in)
	h.sendModel(hook, in)
	sendContextUse(hook, agyContextUse, h.api("api/ai/context-use"))
	return agyprogram.Empty
}

// sendModel は、会話のモデルを常駐に知らせ、知らせたモデルを会話の成果物のフォルダに書き留める（常駐が立っていなければ書き留めない。立ったあとの呼び出しで知らせる）
func (h agyHooks) sendModel(hook hookInput, in agyprogram.Input) {
	api := h.api("api/ai/model")
	if api == nil || hook.SessionID == "" || in.ModelName == "" {
		return
	}
	sendModel(hook, api)
	agyprogram.RememberModel(in.ArtifactDirectoryPath, in.ModelName)
}

// contextUse は、ツールを使い終えたフック: ツールを使い終えた事を知らせる
func (h agyHooks) contextUse(in agyprogram.Input) []byte {
	sendContextUse(antigravityHookInput(in), agyContextUse, h.api("api/ai/context-use"))
	return agyprogram.Empty
}

// stop は、ターンの終わりのフック: 作業名を ADE のワークスペースの表示名に書き、ターンの終わりを知らせる。
// 利用者が中断したのでないターンの終わりに、AI がする事が残っていれば、1 度だけ続けさせる
func (h agyHooks) stop(in agyprogram.Input) []byte {
	hook := antigravityHookInput(in)
	if !in.Subagent() {
		hook.Rename = h.ren
		workTitle(hook, h.api("api/ai/work-title"))
	}
	sendContextUse(hook, agyContextUse, h.api("api/ai/context-use"))
	if !in.KeepableTurnEnd() {
		return agyprogram.Empty
	}
	var keep []byte
	blockForHandoff(io.Discard, hook, h.api("api/ai/handoff-due"), func(_ io.Writer, reason string) {
		keep = agyprogram.KeepTurnGoing(reason)
	})
	if keep == nil {
		return agyprogram.Empty
	}
	return keep
}

// agyContextUse は、Antigravity の会話のコンテキストの量（会話の記録にモデルの上限が無いので、読めないとする）
func agyContextUse(hookInput) (aiwire.ContextUse, bool) {
	return aiwire.ContextUse{}, false
}

type antigravityPromptCmd struct{}

// Run は、モデルの呼び出しの前のフックの答えを出す（フックは何があっても 0 で終える）
func (antigravityPromptCmd) Run(call partCall) error {
	_, _ = os.Stdout.Write(liveAgyHooks(call.newerPart()).prompt(stdinAgyInput()))
	return nil
}

type antigravityModelCmd struct{}

// Run は、会話の始まりのフックの答えを出す
func (antigravityModelCmd) Run() error {
	_, _ = os.Stdout.Write(liveAgyHooks(nil).model(stdinAgyInput()))
	return nil
}

type antigravityContextUseCmd struct{}

// Run は、ツールを使い終えたフックの答えを出す
func (antigravityContextUseCmd) Run() error {
	_, _ = os.Stdout.Write(liveAgyHooks(nil).contextUse(stdinAgyInput()))
	return nil
}

type antigravityStopCmd struct{}

// Run は、ターンの終わりのフックの答えを出す
func (antigravityStopCmd) Run() error {
	_, _ = os.Stdout.Write(liveAgyHooks(nil).stop(stdinAgyInput()))
	return nil
}

// antigravityPartFailed は、部品の行を読めなかったフックの答えを out に書く: 原因の部品と直し方 text を、文を足せるフック（会話の始まりとターンの頭の呼び出し）でだけ会話に足す
func antigravityPartFailed(out io.Writer, text string) {
	writeAgyPartFailed(out, stdinAgyInput(), text)
}

// writeAgyPartFailed は、フックの入力 in に、部品の行を読めなかった答え（原因の部品と直し方 text）を out に書く
func writeAgyPartFailed(out io.Writer, in agyprogram.Input, text string) {
	if in.HookEventName == agyprogram.SessionStartName || in.TurnStart() {
		_, _ = out.Write(agyprogram.Inject(text))
		return
	}
	_, _ = out.Write(agyprogram.Empty)
}
