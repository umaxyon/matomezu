package desktop

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	grokprogram "github.com/umaxyon/matomezu/clients/grok/program"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Hooks は、アプリのフックの中身と、それが使う口（入口が組み立てる。テストで差し替える。文の書き留めは、端末の Grok と同じ物を使う）
type Hooks struct {
	agenthook.Ports
	grokprogram.Held
	Calls     CallMarks
	Tools     []string                             // MCP 公開ツールの名前
	WatchText func() string                        // 起こす知らせの watch を動かすよう AI に伝える文
	AppWakes  func() (since time.Time, wakes bool) // アプリの MCP の側に、アプリに頼んで会話を起こすプロセスが今いるかと、いればそれが待ち始めた時
}

// RenameSession は会話に作業名を付ける。アプリが応じなくても参加や知らせを止めない。
func RenameSession(session, title string) {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	_ = UserDaemon(home).SetSessionTitle(ctx, session, title)
}

// input は、フック event の入力 in を、AI を問わないフックの入力に読み替える
func (h Hooks) input(event string, in Input) agenthook.Input {
	return agenthook.Input{
		SessionID: in.ConversationID, HookEventName: event, Model: in.ModelName(), Prompt: in.Prompt, ToolName: in.ToolName, ToolInput: in.ToolInput,
		Cwd: in.Folder(), StopHookActive: in.Kept(),
	}
}

// talkSuffix は、利用者の会話（話しかけられたか、引き継ぎを見終えた会話）の印のファイルの名前の終わり（サブエージェントの親の会話を、ターンの id と見分ける）
const talkSuffix = ".talk"

func (h Hooks) remember(session string) {
	if file := h.File(session, talkSuffix); file != "" {
		_ = os.WriteFile(file, nil, 0o600)
	}
}

func (h Hooks) known(session string) bool {
	file := h.File(session, talkSuffix)
	if file == "" {
		return false
	}
	_, err := os.Stat(file)
	return err == nil
}

// movingSuffix は、作業フォルダを移そうとした会話の書き留め（Moving）のファイルの名前の終わり
const movingSuffix = ".moving"

// noteMoving は、会話が作業フォルダを移すツールを使う前なら、行き先を書き留める。移らずにほかのツールを使っていれば、書き留めを消す
func (h Hooks) noteMoving(in Input) {
	file, to := h.File(in.ConversationID, movingSuffix), in.MovesTo()
	if file == "" || in.ParentOfTool(h.known) != "" {
		return
	}
	if to == "" {
		if m, ok := readMoving(file); ok && m.Stayed(time.Now()) {
			_ = os.Remove(file)
		}
		return
	}
	body, _ := json.Marshal(Moving{From: in.ConversationID, To: to, At: time.Now()})
	_ = os.WriteFile(file, body, 0o600)
}

func readMoving(file string) (m Moving, ok bool) {
	body, err := os.ReadFile(file)
	return m, err == nil && json.Unmarshal(body, &m) == nil
}

func (h Hooks) movings() (movings []Moving) {
	if h.Dir == "" {
		return nil
	}
	files, _ := filepath.Glob(filepath.Join(h.Dir, "*"+movingSuffix))
	for _, file := range files {
		if m, ok := readMoving(file); ok {
			movings = append(movings, m)
		}
	}
	return movings
}

// carryNamed は、まだ知らない会話が、作業フォルダを移して作り直された物なら、前の会話を名指して参加者を移させ、閉じた watch を動かし直すよう書き留める。
// 利用者が同じフォルダで始めた会話と取り違えないよう、話しかけのフックからは呼ばない。常駐に届かなければ、次のフックで頼み直す
func (h Hooks) carryNamed(in Input) {
	session := in.ConversationID
	if grokprogram.HeldFile(session) == "" || h.known(session) || in.ParentOfTool(h.known) != "" {
		return
	}
	from := MovedFrom(in, h.movings(), time.Now())
	if from == "" {
		return
	}
	hook := h.input("UserPromptSubmit", in)
	hook.Prompt, hook.Woken = "", true
	said := h.Talked(hook, "", agenthook.Talk{Replaces: from, JoinedApart: true, JoinedMax: grokprogram.JoinedMax})
	if said.JoinedState == "" {
		return
	}
	h.remember(session)
	_ = os.Remove(h.File(from, movingSuffix))
	h.Hold(session, said.Joined)
	h.Hold(session, said.ForAI)
	// 前の会話の watch は、会話と一緒に必ず閉じる。常駐は切れて間もない間は伝えないので（watchDue）、短いターンでも伝わるよう、訊かずに伝える
	if said.JoinedState == aiwire.JoinedHeld && said.Joined != "" {
		if _, wakes := h.AppWakes(); !wakes {
			h.Hold(session, h.WatchText())
		}
	}
}

// linksSuffix は、前の会話から作り直されたかもしれない会話の、記録にあった join の link を書き留めるファイルの名前の終わり
const linksSuffix = ".links"

// carryByLinks は、carryNamed で移せなかった会話のための道: 利用者がまだ話しかけていない会話（作業フォルダを移すと、アプリは会話を新しい id で作り直して続ける）なら、
// 記録にある join の link を常駐に知らせて、前の会話の参加者を移させる。前の会話の watch はすぐには閉じないので、移るまでフックのたびに頼む（link は書き留めて、記録は読み直さない）。
// アプリは記録のファイルを、作り直した会話の最初のターンの終わりに初めて作るので、そのターンでは効かない
func (h Hooks) carryByLinks(in Input) {
	session := in.ConversationID
	file := h.File(session, linksSuffix)
	if file == "" || in.ParentOfTool(h.known) != "" {
		return
	}
	kept, err := os.ReadFile(file)
	links := strings.Fields(string(kept))
	if err != nil {
		if h.known(session) {
			return
		}
		home, _ := os.UserHomeDir()
		read := false
		if links, read = JoinLinks(Transcript(home, grokprogram.HeldFile(session))); !read {
			return
		}
		if len(links) > 0 {
			_ = os.WriteFile(file, []byte(strings.Join(links, "\n")), 0o600)
		}
		h.remember(session)
	}
	if len(links) == 0 {
		return
	}
	api := h.API(aiwire.TalkedPath)
	if api == nil {
		return
	}
	body, _ := json.Marshal(aiwire.TalkedCandidates{
		SessionID: session, Candidates: links, Moved: true, Joined: aiwire.JoinedApart, JoinedMax: grokprogram.JoinedMax,
	})
	var talk aiwire.SessionTalk
	if got, err := api(body); err != nil || json.Unmarshal(got, &talk) != nil || talk.Joined != aiwire.JoinedHeld {
		return
	}
	_ = os.Remove(file)
	h.Hold(session, talk.Carried)
	for _, w := range talk.Welcomes {
		h.Hold(session, w.ForAI)
	}
}

// appWakesSoon は、アプリに頼んで起こすプロセスが待ち始めてから、開いている会話を常駐に伝え終えるまでの間
const appWakesSoon = time.Minute

// watchDue は、会話 session の AI に、起こす知らせの watch を動かすよう伝える文（要らなければ空）。talked は、利用者が話しかけたターンの始まりか。
// アプリに頼んで起こすプロセスがいれば、それが会話を受けるまで待ち、受けないままなら（daemon の一覧に無い会話など）、ツールのあとに伝える。常駐は訊かれると伝えたと数えるので、待つ間は訊かない
func (h Hooks) watchDue(session string, talked bool) string {
	if since, wakes := h.AppWakes(); wakes && (talked || time.Since(since) < appWakesSoon) {
		return ""
	}
	if !AskWatchDue(session, talked, h.API(aiwire.WatchDuePath)).Due {
		return ""
	}
	return h.WatchText()
}

// AskWatchDue は、会話 session が起こす知らせの watch を要るかと、知らせが今届くかを、常駐の口 api に訊く（訊けなければゼロ値）
func AskWatchDue(session string, talked bool, api agenthook.API) (due aiwire.WatchDue) {
	if api == nil || session == "" {
		return due
	}
	body, _ := json.Marshal(aiwire.WatchDueRequest{SessionID: session, Talked: talked})
	if got, err := api(body); err != nil || json.Unmarshal(got, &due) != nil {
		return aiwire.WatchDue{}
	}
	return due
}

func (h Hooks) SessionStart(in Input) []byte {
	h.DropOld()
	h.Calls.dropOld()
	h.SendSession(h.input("SessionStart", in))
	return nil
}

// Prompt は、話しかけのフックの答え（ターンの始まりを常駐に知らせ、AI に渡す文を添える。part は grokprogram の Hooks.Prompt と同じ）
func (h Hooks) Prompt(in Input, part *aiwire.PartMismatch) []byte {
	session := in.ConversationID
	if file := h.File(session, movingSuffix); file != "" {
		_ = os.Remove(file) // 話しかけられた会話は、移っていない
	}
	h.carryByLinks(in)
	h.remember(session)
	said := h.Talked(h.input("UserPromptSubmit", in), h.Annotations(session), agenthook.Talk{PartMismatch: part, JoinedMax: grokprogram.JoinedMax})
	h.Hold(session, said.Joined)
	h.Hold(session, said.ForAI)
	h.Hold(session, h.watchDue(session, true))
	return Inject(h.Take(session))
}

// PreTool は、ツールを使う前のフックの答え。ほかの AI が同じ worktree に居ることを伝える文は、この答えでは渡せないので書き留める
func (h Hooks) PreTool(in Input) []byte {
	h.noteMoving(in)
	h.carryNamed(in)
	h.carryByLinks(in)
	parent := in.ParentOfTool(h.known)
	if in.MatomezuCall(h.Tools) {
		if parent != "" && in.Joins() {
			return DenyCall(agenthook.SubagentJoinText)
		}
		return AddCall(in, parent, h.Calls)
	}
	if paths := in.EditPaths(); len(paths) > 0 {
		hook := h.input("PreToolUse", in)
		if parent != "" {
			hook.SessionID, hook.AgentID = parent, in.ConversationID
		}
		h.Hold(in.ConversationID, h.WorktreeEditNotice(hook, paths))
	}
	return nil
}

func (h Hooks) PostTool(in Input) []byte {
	session := in.ConversationID
	h.carryByLinks(in)
	if in.ParentOfTool(h.known) == "" {
		hook := h.input("PostToolUse", in)
		h.SendContextUse(hook, readContextUse)
		if in.Joins() {
			h.WorkTitle(hook)
		}
		h.Hold(session, h.watchDue(session, false))
	}
	return Inject(h.Take(session))
}

// readContextUse は、デスクトップ版の会話の記録から、今のコンテキストの量と上限を読む（context.go）
func readContextUse(hook agenthook.Input) aiwire.ContextUse {
	home, _ := os.UserHomeDir()
	return ReadContextUse(home, hook.SessionID)
}

// PreCompact は、会話のコンパクトの前のフックで常駐に知らせ、参加を伝える文を書き留める（アプリにコンパクトのあとのフックは無い。文は次のツールのあとかターンの終わりに渡る）
func (h Hooks) PreCompact(in Input) []byte {
	h.Hold(in.ConversationID, h.CompactStarting(in.ConversationID, grokprogram.JoinedMax))
	return nil
}

// Stop は、ターンの終わりのフックの答え。続けさせてよい終わりに、AI に渡していない文か、AI がする事が残っていれば、1 度だけターンを続けさせる。
// 続けさせずに終わるなら、watch がリフレッシュを始めてよいと常駐に伝える
func (h Hooks) Stop(in Input) []byte {
	hook := h.input("Stop", in)
	h.SendContextUse(hook, readContextUse)
	if !in.Completed() {
		return nil
	}
	h.WorkTitle(hook)
	if !in.Kept() {
		h.Hold(in.ConversationID, h.HandoffDue(hook))
		if text := h.Take(in.ConversationID); text != "" {
			return KeepTurnGoing(text)
		}
	}
	h.RefreshReady(in.ConversationID)
	return nil
}

// PartFailed は、部品の行を読めなかったフックの答え（話しかけのフックにだけ、原因の部品と直し方 text を渡す）
func PartFailed(in Input, text string) []byte {
	if in.Event == "beforeSubmitPrompt" {
		return Inject(text)
	}
	return nil
}
