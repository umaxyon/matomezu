package agenthook

// 話しかけのフック: ターンの始まりを常駐に知らせ、会話の記録から使い捨ての uuid を拾って参加者にセッション id を結ばせ、常駐の答えをフックの答えの形にする
//
// 結べた参加者を利用者に伝えるのはフックの JSON の出力（systemMessage が利用者に見え、sessionTitle が Claude Code のセッション名になり、additionalContext が AI に届く）。
// FormatSplit では、AI の種類を問わない JSON（message は利用者に見せる文、forAi は AI に足す文、sessionTitle は会話の題名）を出す

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"regexp"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/process"
)

const (
	// chunkBytes は、会話の記録を後ろから読む 1 度の大きさ
	chunkBytes = 256 << 10
	// scanBytes は、会話の記録を後ろから読む合計の上限
	scanBytes = 8 << 20
)

var uuidShape = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)

// 話しかけのフックの答えの形
const (
	FormatHook  = "hook"  // AI のフックの JSON（Claude Code・Codex のフックが読む形）。伝えることが無ければ context だけを文のまま
	FormatSplit = "split" // AI の種類を問わない JSON（利用者に見せる文・AI に足す文・題名を分けた物）。伝えることも context も無ければ何も書かない
)

// TalkedSplit は、ターンの始まりの答えを、AI の種類を問わずに分けた物。--format split はこの形で書く（無い物は書かない）
type TalkedSplit struct {
	Message      string `json:"message,omitempty"`      // 利用者に見せる文
	ForAI        string `json:"forAi,omitempty"`        // AI に足す文（このターンの AI への入力に添える）
	SessionTitle string `json:"sessionTitle,omitempty"` // 会話の題名（常駐が決めた作業名）
	// 以下は、参加を伝える文を分けて答えるとき（Talk.JoinedApart）だけ
	Joined      string `json:"joined,omitempty"`      // 参加を伝える文（会話に持ち続け、ターンごとには消さない。新しい物で置き換える）
	JoinedState string `json:"joinedState,omitempty"` // その会話に参加者が結ばれているか（aiwire.JoinedHeld か JoinedNone。none なら持ち続けた参加を伝える文を捨てる。古い常駐なら無い）
}

// Talk は、話しかけのフックの、AI のプログラムごとの事情（無い物はゼロ値）
type Talk struct {
	Titled       bool                              // FormatHook の答えに会話の題名 sessionTitle を書くか（それを読む AI のプログラムだけ。知らない項目のある JSON を断る AI がある）
	Thread       func(host, session string) string // AI のプログラムのプロセス id とセッション id からチャットスレッドの id を読む物（nil か空なら送らない）
	RefreshModes []string                          // AI のプログラムの部品ができると名乗った、リフレッシュリクエストのやり方（aiwire.RefreshClear・RefreshCompact。できなければ空）
	Update       UpdateReport                      // 会話が読み込んだ AI ごとの部品が、今入っている物より古いかの知らせ（分からない・古くないなら Fix が空）
	PartMismatch *aiwire.PartMismatch              // 部品が、それを動かすこの matomezu より新しい事（常駐が受けなければ、フックが自分で AI に伝える。新しくない・分からないなら nil）
	WakesStopped string                            // 起こす知らせが会話に届かないままだと AI に伝える文（会話に参加者が結ばれているときだけ足す。空なら伝えない）
	JoinedMax    int                               // フックが AI に渡せる、参加を伝える文の字数の上限（常駐が収める。0 は上限なし）
	JoinedApart  bool                              // 参加を伝える文をターンごとの文と分けて答える（TalkedSplit の Joined。参加を伝える文を別に持ち続ける部品だけ）
	Replaces     string                            // この会話に置き換えられた前の会話のセッション id（部品が名指したときだけ。空なら送らない）
}

// UpdateReport は、会話が読み込んだ AI ごとの部品（プラグイン）が、今入っている物より古いかの知らせ。
// Fix は直し方（reload: 会話の部品が自分で読み直す、restart: 起動し直さないと入らない。古くない・分からないなら空）、Installed は今入っている物の印（同じ更新を 2 度数えないため）
type UpdateReport struct {
	Fix       string
	Installed string
}

// AnswerPrompt は、話しかけのフック hook: 待つアノテーションの文を添えて、ターンの始まりを常駐に知らせ、フックの答えを out に出す。
// サブエージェントの中のフックなら何もしない（ここで渡す文は親の会話に宛てた物で、1 度しか渡らない）
func (p Ports) AnswerPrompt(out io.Writer, hook Input, t Talk) {
	if hook.AgentID != "" {
		return
	}
	notes := p.Annotations(hook.SessionID)
	hook.Host = p.Host()
	p.WriteTalked(out, hook, notes, FormatHook, t)
}

// Talked はターンの始まりを常駐に知らせ、AI の種類を問わない答えを返す。context は、フックが AI に添える文（annotations の出力など）
func (p Ports) Talked(hook Input, context string, t Talk) TalkedSplit {
	said := p.talked(hook, context, t)
	said.rename()
	return said.split
}

// WriteTalked は、Talked の答えを答えの形 format（FormatHook か FormatSplit）で out に書く（作業名は、AI のプログラムを待たせないよう、答えを書いたあとに付ける）。
// FormatHook では、伝えることがあるときは 1 つの JSON を書き（利用者に見せる文が無ければ systemMessage は書かない）、無ければ context だけをそのまま書く（フックの出力は JSON か文のどちらか 1 つ）
func (p Ports) WriteTalked(out io.Writer, hook Input, context, format string, t Talk) {
	said := p.talked(hook, context, t)
	defer said.rename()
	split := said.split
	if format == FormatSplit {
		if split != (TalkedSplit{}) {
			_ = json.NewEncoder(out).Encode(split)
		}
		return
	}
	title := split.SessionTitle
	if !said.tells && (title == "" || !t.Titled) {
		if strings.TrimSpace(said.context) != "" {
			fmt.Fprintln(out, strings.TrimRight(said.context, "\n"))
		}
		return
	}
	special := map[string]any{"hookEventName": hook.EventName(), "additionalContext": split.ForAI}
	if title != "" && t.Titled {
		special["sessionTitle"] = title
	}
	answer := map[string]any{"hookSpecificOutput": special}
	if said.welcomed {
		answer["systemMessage"] = split.Message
	}
	_ = json.NewEncoder(out).Encode(answer)
}

// said は、ターンの始まりを知らせた答え
type said struct {
	split    TalkedSplit
	context  string // フックが自分で AI に添える文
	tells    bool   // 常駐が AI か利用者に伝える文があるか
	welcomed bool   // 参加を利用者に伝えるか
	rename   func() // 決まった作業名を、ADE のワークスペースの表示名と会話に付ける
}

func (p Ports) talked(hook Input, context string, t Talk) said {
	var reply aiwire.SessionTalk
	if api := p.API(aiwire.TalkedPath); api != nil {
		reply = askTalked(hook, t, api)
	}
	if t.PartMismatch != nil && !reply.PartMismatchSeen {
		context = strings.TrimSpace(context + "\n" + t.PartMismatch.Text())
	}
	if t.WakesStopped != "" && reply.Joined == aiwire.JoinedHeld {
		context = strings.TrimSpace(context + "\n" + t.WakesStopped)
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
		if t.JoinedApart {
			joined = append(joined, w.ForAI)
		} else {
			ai = append(ai, w.ForAI)
		}
	}
	// セッション名に書く作業名は常駐が決める（結ばれた参加者が 1 人で、利用者の設定が書き換えを止めていないときだけ。元のセッション名は常駐の参加者が持っている）
	title := reply.WorkTitle
	if reply.SessionTitle != nil {
		title = *reply.SessionTitle
	}
	if title == "" {
		title = reply.LeftTitle
	}
	return said{
		split: TalkedSplit{
			Message: strings.Join(say, "\n"), ForAI: strings.TrimSpace(strings.Join(append(ai, context), "\n")), SessionTitle: title,
			Joined: strings.Join(joined, "\n"), JoinedState: reply.Joined,
		},
		context:  context,
		tells:    len(reply.Welcomes) > 0 || reply.ForAI != "",
		welcomed: len(reply.Welcomes) > 0,
		rename: func() {
			if title != "" && p.RenameSession != nil && hook.AgentID == "" && hook.SessionID != "" {
				p.RenameSession(hook.SessionID, title)
			}
			if reply.WorkTitle != "" && p.RenameWorkspace != nil {
				p.RenameWorkspace(hook.Cwd, reply.WorkTitle)
			}
		},
	}
}

// HostSpace は、フックが添える AI のプログラムのプロセス id host の通じる範囲の印（host が空なら空。常駐は、同じ範囲の watch の起こす知らせの通り道にだけ、後の会話を覚えさせる）
func HostSpace(host string) string {
	if host == "" {
		return ""
	}
	return process.Space()
}

// askTalked は、ターンの始まりを知らせ、結ばれていない参加者がいるなら会話の記録を後ろから調べて結ばせる。チャットスレッドの id が分かれば、どの呼び出しにも添える
// （常駐は、結んだ参加者に覚え、この会話が誰にも結ばれていなければ、同じチャットスレッドの参加者を移す）。常駐の答えが読めなければ空を返す
func askTalked(hook Input, t Talk, api API) aiwire.SessionTalk {
	var reply aiwire.SessionTalk
	thread := ""
	if t.Thread != nil {
		thread = t.Thread(hook.Host, hook.SessionID)
	}
	session := aiwire.TalkedSession{
		TalkedCandidates: aiwire.TalkedCandidates{SessionID: hook.SessionID, JoinedMax: max(0, t.JoinedMax)},
		Host:             hook.Host, HostSpace: HostSpace(hook.Host), ChatThread: thread,
	}
	first := aiwire.TalkedRequest{
		TalkedSession: session, Woken: hook.Woken, Prompt: hook.Prompt, Replaces: t.Replaces,
		RefreshModes: t.RefreshModes, PartMismatch: t.PartMismatch,
	}
	if len(t.RefreshModes) > 0 {
		clearable := slices.Contains(t.RefreshModes, aiwire.RefreshClear)
		first.Refreshable = &clearable
	}
	if t.JoinedApart {
		first.Joined = aiwire.JoinedApart
	}
	if t.Update.Fix != "" {
		first.PendingUpdate = t.Update.Fix
		first.Installed = &t.Update.Installed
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
