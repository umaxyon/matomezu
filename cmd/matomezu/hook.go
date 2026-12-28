package main

// 話しかけのフック（talked）: AI の話しかけのフック（Claude Code・Codex の UserPromptSubmit）が標準入力に渡す JSON（session_id・transcript_path）から、
// ターンの始まりを常駐に知らせ、会話の記録から使い捨ての uuid を拾って参加者にセッション id を結ばせ、結べた参加者を利用者に伝える。
// 伝えるのはフックの JSON の出力（systemMessage が利用者に見え、sessionTitle が Claude Code のセッション名になり、additionalContext が AI に届く）。
// --format split では、AI の種類を問わない JSON（message は利用者に見せる文、forAi は AI に足す文、sessionTitle は会話の題名）を出し、
// AI の側の部品（opencode のプラグインなど）が、その AI のプログラムでの見せ方・渡し方を決める。
//
// モデルのフック（model）: AI の SessionStart と PostModelSwitch のフックが標準入力に渡す JSON（session_id と、model か to_model）から、
// セッションのモデルを常駐に知らせる（参加者の様子に出す）。Claude Code では、ツールを使い終えた・ターンが終わったフックも知らせる（claudeModelNow）。
//
// どちらも、フックが --host で渡す AI のプログラム（Claude Code など）のプロセス id を添える。常駐は、セッション id が変わったとき（/clear など）、
// 同じプロセス id の参加者に新しいセッション id を結び直す

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/process"
)

type talkedCmd struct {
	Context string `help:"Text the hook adds to what it tells AI (such as the output of annotations). It is printed as it is when there is nothing to say as JSON."`
	Host    string `help:"Process id of AI's host program (such as Claude Code). The server ties a new session id of the same process to its participant (after /clear)."`
	Format  string `default:"hook" enum:"hook,split" help:"Shape of the answer: hook (the hook's JSON that Claude Code and Codex read; --context as it is when there is nothing else to say) or split (one JSON for any AI program: message to show the user, forAi to add to what AI reads this turn, sessionTitle for the conversation; nothing when all are empty)."`
	Woken   bool   `help:"The turn was started by a wake notice (such as matomezu deliver), not by the user talking."`
}

type modelCmd struct {
	Host string `help:"Process id of AI's host program (such as Claude Code). The server ties a new session id of the same process to its participant (after /clear)."`
}

// Run は、AI のターンの始まりを常駐に知らせる（AI のフックが呼ぶ。フックの JSON が標準入力に来る）。
// 常駐を立てず、立っていない・答えないときは何もしない（AI のターンを止めない。--context があればそれだけ書く）
func (c *talkedCmd) Run() error {
	hook := stdinHook()
	hook.Host = c.Host
	hook.Woken = c.Woken
	talked(os.Stdout, hook, c.Context, c.Format, runningAPI(aiwire.TalkedPath))
	return nil
}

// Run は、AI のセッションのモデルを常駐に知らせる（AI のフックが呼ぶ。フックの JSON が標準入力に来る）。
// 常駐を立てず、立っていない・答えないときは何もしない
func (c *modelCmd) Run() error {
	hook := stdinHook()
	hook.Host = c.Host
	sendModel(hook, runningAPI(aiwire.ModelPath))
	return nil
}

// stdinHookBytes は、標準入力に来たフックの入力（端末なら読まない）
func stdinHookBytes() []byte {
	if st, err := os.Stdin.Stat(); err != nil || st.Mode()&os.ModeCharDevice != 0 {
		return nil
	}
	b, _ := io.ReadAll(io.LimitReader(os.Stdin, 16<<20))
	return b
}

// stdinHook は、標準入力に来たフックの JSON（端末なら読まない）
func stdinHook() hookInput {
	if in, err := os.Stdin.Stat(); err == nil && in.Mode()&os.ModeCharDevice == 0 {
		return readHookInput(os.Stdin)
	}
	return hookInput{}
}

// runningAPI は、立っている常駐の POST path を呼ぶ口（立っていなければ nil。常駐を立てない）
func runningAPI(path string) hookAPI {
	h, err := openHome()
	if err != nil {
		return nil
	}
	s, err := running(h)
	if err != nil || s == nil {
		return nil
	}
	return func(body []byte) ([]byte, error) {
		out, _, _, err := send(s, http.MethodPost, path, body, nil)
		return out, err
	}
}

// effortSetting は、フックの標準入力の effort
type effortSetting struct {
	Level string `json:"level"`
}

// hookInput はフックの標準入力の JSON のうち、使う所
type hookInput struct {
	SessionID      string                     `json:"session_id"`
	TurnID         string                     `json:"turn_id"` // フックが走ったターンの id（Codex）
	TranscriptPath string                     `json:"transcript_path"`
	HookEventName  string                     `json:"hook_event_name"`  // 話しかけのフックのイベント名（答えに同じ名前を書く。無ければ UserPromptSubmit）
	Model          string                     `json:"model"`            // SessionStart と、ツールを使い終えた・ターンが終わったフックのモデル
	Source         string                     `json:"source"`           // SessionStart の、会話が始まった訳（compact は会話のコンパクトのあと。sourceCompact）
	ToModel        string                     `json:"to_model"`         // PostModelSwitch の、切り替えた先のモデル
	Prompt         string                     `json:"prompt"`           // 話しかけのフックの、ターンを始めた入力
	ToolName       string                     `json:"tool_name"`        // ツールを使う前・使い終えた・許可を求めたフックの、ツールの名前
	ToolInput      json.RawMessage            `json:"tool_input"`       // ツールを使い終えた・許可を求めたフックの、ツールに渡した入力
	ToolUseID      string                     `json:"tool_use_id"`      // ツールを使う前のフックと、自動モードがツールの使用を断ったフックの、ツールの呼び出しの id
	ToolCallID     string                     `json:"-"`                // ツールの呼び出しの id（Antigravity など、許可待ちと PostToolUse で同じ呼び出し id を持つ AI の突き合わせ用）
	Reason         string                     `json:"reason"`           // 自動モードがツールの使用を断ったフックの、断ったわけ
	LastTools      []string                   `json:"-"`                // ターンが終わったフックが会話の記録から読んだ、最後に使ったツールの呼び出しの id の並び（読めない部品は空）
	EffortSetting  effortSetting              `json:"effort"`           // ツールを使い終えた・ターンが終わったフックの、モデルの effort（Claude Code と、opencode の部品のモデルの知らせ。effort の無いモデルなら無い）
	Host           string                     `json:"-"`                // AI のプログラムのプロセス id（フックが --host で渡す）
	Woken          bool                       `json:"-"`                // 起こす知らせで始まったターン（フックが --woken で渡す。渡せない AI のプログラムは、その AI の事情で入力から見分ける。hookPorts.prompt。知らせをそのまま入力の道で受ける AI のプログラムは、talked に添える入力を常駐が照らす）
	Titled         bool                       `json:"-"`                // formatHook の答えに sessionTitle を書くか（それを読む AI のプログラムだけ。知らない項目のある JSON を断る AI がある）
	Cwd            string                     `json:"cwd"`              // AI のセッションのフォルダ
	AgentID        string                     `json:"agent_id"`         // サブエージェントの中のフックなら、そのサブエージェントの id
	StopHookActive bool                       `json:"stop_hook_active"` // ターンの終わりのフックが止めて続けさせた続きのターンの終わり（Claude Code）
	RenameSession  func(session, name string) `json:"-"`                // フックの出力で名前を変えられないアプリ用
	// Rename は、作業名を ADE のワークスペースの表示名にも書く（dir は AI のセッションのフォルダ。答えを書いたあとに呼ぶ。nil なら書かない）
	Rename func(dir, name string) `json:"-"`
	// Replaces は、AI の側の部品が、この会話に置き換えられたと名指した前の会話のセッション id（opencode の /new と /clear、Grok Build のアプリの作業フォルダの移し。フックが --replaces で渡す。空なら送らない）
	Replaces string `json:"-"`
	// Thread は、プロセス id host の AI のプログラムがセッション session で動いているときの、チャットスレッドの id（その AI の事情で読む。nil か空なら送らない）
	Thread func(host, session string) string `json:"-"`
	// RefreshModes は、AI のプログラムの部品ができるリフレッシュリクエストのやり方（話しかけに添えて名乗る。会話のクリアができれば、古い常駐のため refreshable も添える）
	RefreshModes []string `json:"-"`
	// Update は、会話が読み込んだ AI ごとの部品が、今入っている物より古いかの知らせ（話しかけに添える。分からない・古くないなら Fix が空）
	Update updateReport `json:"-"`
	// PartMismatch は、AI ごとの部品が、それを動かすこの matomezu より新しい事（話しかけに添える。常駐が受けなければ、フックが自分で AI に伝える。新しくなければ nil）
	PartMismatch *aiwire.PartMismatch `json:"-"`
	// WakesStopped は、起こす知らせが会話に届かないままだと AI に伝える文（会話に参加者が結ばれているときだけ足す。空なら伝えない）
	WakesStopped string `json:"-"`
	// JoinedMax は、フックが AI に渡せる、参加を伝える文の字数の上限（話しかけに添えて名乗る。常駐が収める。0 は上限なし）
	JoinedMax int `json:"-"`
	// ChecksReplies は、AI ごとの部品が、呼び出しの結果に載せた知らせが AI に渡ったかをターンの終わりに確かめる（コンテキストの量に添えて名乗る。checkReplies）
	ChecksReplies bool `json:"-"`
	// Effort は、AI ごとの部品が読んだ、モデルの effort（nil は分からない。空は effort の無いモデル）
	Effort *string `json:"-"`
	// JoinedApart は、参加を伝える文をターンごとの文と分けて答える（--format split の joined。参加を伝える文を別に持ち続ける部品が --joined=split で名乗る）
	JoinedApart bool `json:"-"`
}

// updateReport は、会話が読み込んだ AI ごとの部品（プラグイン）が、今入っている物より古いかの知らせ。
// Fix は直し方（reload: 会話の部品が自分で読み直す、restart: 起動し直さないと入らない。古くない・分からないなら空）、Installed は今入っている物の印（同じ更新を 2 度数えないため）
type updateReport struct {
	Fix       string
	Installed string
}

// eventName は、フックの出力に書くイベント名（入力のイベント名。無ければ UserPromptSubmit）
func (in hookInput) eventName() string {
	if in.HookEventName != "" {
		return in.HookEventName
	}
	return "UserPromptSubmit"
}

// model は、フックが知らせるモデル（切り替えた先があればそれ。どちらも無ければ空）
func (in hookInput) model() string {
	if in.ToModel != "" {
		return in.ToModel
	}
	return in.Model
}

func readHookInput(r io.Reader) hookInput {
	var in hookInput
	// ツールのフックの入力には、ツールに渡した文や、写した画面も入る
	b, err := io.ReadAll(io.LimitReader(r, 64<<20))
	if err == nil {
		_ = json.Unmarshal(b, &in)
	}
	return in
}

// hookAPI は、フックが使う常駐のエンドポイント(MCP)の 1 つ（POST /api/ai/talked か /api/ai/model）を呼ぶ口（常駐が立っていなければ nil）
type hookAPI func(body []byte) ([]byte, error)

const (
	// chunkBytes は、会話の記録を後ろから読む 1 度の大きさ
	chunkBytes = 256 << 10
	// scanBytes は、会話の記録を後ろから読む合計の上限
	scanBytes = 8 << 20
)

var uuidShape = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)

// 話しかけのフックの答えの形（talked の --format）
const (
	formatHook  = "hook"  // AI のフックの JSON（Claude Code・Codex のフックが読む形）。伝えることが無ければ context だけを文のまま
	formatSplit = "split" // AI の種類を問わない JSON（利用者に見せる文・AI に足す文・題名を分けた物）。伝えることも context も無ければ何も書かない
)

// talkedSplit は、--format split の答え（無い物は書かない）
type talkedSplit struct {
	Message      string `json:"message,omitempty"`      // 利用者に見せる文
	ForAI        string `json:"forAi,omitempty"`        // AI に足す文（このターンの AI への入力に添える）
	SessionTitle string `json:"sessionTitle,omitempty"` // 会話の題名（常駐が決めた作業名）
	// 以下は、参加を伝える文を分けて答えるとき（hookInput.JoinedApart）だけ
	Joined      string `json:"joined,omitempty"`      // 参加を伝える文（会話に持ち続け、ターンごとには消さない。新しい物で置き換える）
	JoinedState string `json:"joinedState,omitempty"` // その会話に参加者が結ばれているか（aiwire.JoinedHeld か JoinedNone。none なら持ち続けた参加を伝える文を捨てる。古い常駐なら無い）
}

// talked はターンの始まりを常駐に知らせ、out に答えの形 format（formatHook か formatSplit）で書く。context は、フックが AI に添える文（annotations の出力など）。
// formatHook では、伝えることがあるときは 1 つの JSON を書き（利用者に見せる文が無ければ systemMessage は書かない）、無ければ context だけをそのまま書く（フックの出力は JSON か文のどちらか 1 つ）
func talked(out io.Writer, hook hookInput, context, format string, api hookAPI) {
	var reply aiwire.SessionTalk
	if api != nil {
		reply = askTalked(hook, api)
	}
	if hook.PartMismatch != nil && !reply.PartMismatchSeen {
		context = strings.TrimSpace(context + "\n" + hook.PartMismatch.Text())
	}
	if hook.WakesStopped != "" && reply.Joined == aiwire.JoinedHeld {
		context = strings.TrimSpace(context + "\n" + hook.WakesStopped)
	}
	var say, ai, joined []string
	if reply.ForAI != "" {
		ai = append(ai, reply.ForAI)
	}
	if reply.Carried != "" {
		joined = append(joined, reply.Carried)
	}
	for _, w := range reply.Welcomes {
		say = append(say, w.Message)
		if hook.JoinedApart {
			joined = append(joined, w.ForAI)
		} else {
			ai = append(ai, w.ForAI)
		}
	}
	// セッション名に書く作業名は常駐が決める（結ばれた参加者が 1 人で、利用者の設定が書き換えを止めていないときだけ。元のセッション名は常駐の参加者が持っている）
	title := reply.WorkTitle
	if title != "" && hook.Rename != nil {
		defer hook.Rename(hook.Cwd, title)
	}
	if reply.SessionTitle != nil {
		title = *reply.SessionTitle
	}
	if title == "" {
		title = reply.LeftTitle
	}
	if title != "" && hook.RenameSession != nil && hook.AgentID == "" && hook.SessionID != "" {
		defer hook.RenameSession(hook.SessionID, title)
	}
	forAI := strings.TrimSpace(strings.Join(append(ai, context), "\n"))
	if format == formatSplit {
		split := talkedSplit{Message: strings.Join(say, "\n"), ForAI: forAI, SessionTitle: title, Joined: strings.Join(joined, "\n"), JoinedState: reply.Joined}
		if split != (talkedSplit{}) {
			_ = json.NewEncoder(out).Encode(split)
		}
		return
	}
	if len(reply.Welcomes) == 0 && reply.ForAI == "" && (title == "" || !hook.Titled) {
		if strings.TrimSpace(context) != "" {
			fmt.Fprintln(out, strings.TrimRight(context, "\n"))
		}
		return
	}
	special := map[string]any{"hookEventName": hook.eventName(), "additionalContext": forAI}
	if title != "" && hook.Titled {
		special["sessionTitle"] = title
	}
	answer := map[string]any{"hookSpecificOutput": special}
	if len(say) > 0 {
		answer["systemMessage"] = strings.Join(say, "\n")
	}
	_ = json.NewEncoder(out).Encode(answer)
}

// hostSpace は、フックが添える AI のプログラムのプロセス id host の通じる範囲の印（host が空なら空。常駐は、同じ範囲の watch の起こす知らせの通り道にだけ、後の会話を覚えさせる）
func hostSpace(host string) string {
	if host == "" {
		return ""
	}
	return process.Space()
}

// askTalked は、ターンの始まりを知らせ、結ばれていない参加者がいるなら会話の記録を後ろから調べて結ばせる。チャットスレッドの id が分かれば、どの呼び出しにも添える
// （常駐は、結んだ参加者に覚え、この会話が誰にも結ばれていなければ、同じチャットスレッドの参加者を移す）。常駐の答えが読めなければ空を返す
func askTalked(hook hookInput, api hookAPI) aiwire.SessionTalk {
	var reply aiwire.SessionTalk
	thread := ""
	if hook.Thread != nil {
		thread = hook.Thread(hook.Host, hook.SessionID)
	}
	session := aiwire.TalkedSession{
		TalkedCandidates: aiwire.TalkedCandidates{SessionID: hook.SessionID, JoinedMax: max(0, hook.JoinedMax)},
		Host:             hook.Host, HostSpace: hostSpace(hook.Host), ChatThread: thread,
	}
	first := aiwire.TalkedRequest{
		TalkedSession: session, Woken: hook.Woken, Prompt: hook.Prompt, Replaces: hook.Replaces,
		RefreshModes: hook.RefreshModes, PartMismatch: hook.PartMismatch,
	}
	if len(hook.RefreshModes) > 0 {
		clearable := slices.Contains(hook.RefreshModes, aiwire.RefreshClear)
		first.Refreshable = &clearable
	}
	if hook.JoinedApart {
		first.Joined = aiwire.JoinedApart
	}
	if hook.Update.Fix != "" {
		first.PendingUpdate = hook.Update.Fix
		first.Installed = &hook.Update.Installed
	}
	body, _ := json.Marshal(first)
	out, err := api(body)
	if err != nil || json.Unmarshal(out, &reply) != nil {
		return aiwire.SessionTalk{}
	}
	if !reply.Unbound || hook.SessionID == "" || hook.TranscriptPath == "" {
		return reply
	}
	f, err := os.Open(hook.TranscriptPath)
	if err != nil {
		return reply
	}
	defer f.Close()
	end, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return reply
	}
	seen := map[string]bool{}
	var tail []byte // 1 つ後ろの塊の頭（塊の境目で切れた uuid を拾い直す）
	for read := int64(0); end > 0 && read < scanBytes && reply.Unbound; {
		size := min(int64(chunkBytes), end)
		buf := make([]byte, size)
		if _, err := f.ReadAt(buf, end-size); err != nil && err != io.EOF {
			break
		}
		end -= size
		read += size
		text := append(buf, tail...)
		var found []string
		for _, u := range uuidShape.FindAllString(string(text), -1) {
			if !seen[u] {
				seen[u] = true
				found = append(found, u)
			}
		}
		if len(buf) >= 36 {
			tail = append([]byte(nil), buf[:35]...)
		}
		if len(found) == 0 {
			continue
		}
		ask := session
		ask.Candidates = found
		body, _ := json.Marshal(ask)
		out, err := api(body)
		var next aiwire.SessionTalk
		if err != nil || json.Unmarshal(out, &next) != nil {
			break
		}
		reply.Unbound = next.Unbound
		reply.Welcomes = append(reply.Welcomes, next.Welcomes...)
		if next.WorkTitle != "" || next.SessionTitle != nil { // 結べたら、作業名も決まる
			reply.WorkTitle = next.WorkTitle
			reply.SessionTitle = next.SessionTitle
			reply.LeftTitle = next.LeftTitle
		}
	}
	return reply
}

// hookEvent は、フックのイベント名 name の、POST /api/ai/context-use の event（どれでもなければ空）。
// 名前は Claude Code と Codex で同じ
func hookEvent(name string) string {
	switch name {
	case "PostToolUse":
		return aiwire.EventToolUsed
	case "Stop":
		return aiwire.EventTurnEnded
	case "PermissionRequest":
		return aiwire.EventPermissionAsked
	case "Interrupt", PermissionAnsweredName:
		return aiwire.EventPermissionAnswered
	}
	return ""
}

// PermissionAnsweredName は、AI のプログラムのフックには無い、利用者がツールの使用の許可の問いに答えたことの、フックの入力のイベント名
// （Claude Code の matomezu の mod が、許されたツールが動き出す前に、そのツールの名前と入力を添えて context-use に渡す）
const PermissionAnsweredName = "PermissionAnswered"
