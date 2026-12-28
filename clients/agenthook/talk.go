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

// TalkedSplit は、--format split の答え（無い物は書かない）
type TalkedSplit struct {
	Message      string `json:"message,omitempty"`      // 利用者に見せる文
	ForAI        string `json:"forAi,omitempty"`        // AI に足す文（このターンの AI への入力に添える）
	SessionTitle string `json:"sessionTitle,omitempty"` // 会話の題名（常駐が決めた作業名）
	// 以下は、参加を伝える文を分けて答えるとき（Input.JoinedApart）だけ
	Joined      string `json:"joined,omitempty"`      // 参加を伝える文（会話に持ち続け、ターンごとには消さない。新しい物で置き換える）
	JoinedState string `json:"joinedState,omitempty"` // その会話に参加者が結ばれているか（aiwire.JoinedHeld か JoinedNone。none なら持ち続けた参加を伝える文を捨てる。古い常駐なら無い）
}

// Talked はターンの始まりを常駐に知らせ、out に答えの形 format（FormatHook か FormatSplit）で書く。context は、フックが AI に添える文（annotations の出力など）。
// FormatHook では、伝えることがあるときは 1 つの JSON を書き（利用者に見せる文が無ければ systemMessage は書かない）、無ければ context だけをそのまま書く（フックの出力は JSON か文のどちらか 1 つ）
func Talked(out io.Writer, hook Input, context, format string, api API) {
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
	if format == FormatSplit {
		split := TalkedSplit{Message: strings.Join(say, "\n"), ForAI: forAI, SessionTitle: title, Joined: strings.Join(joined, "\n"), JoinedState: reply.Joined}
		if split != (TalkedSplit{}) {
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
	special := map[string]any{"hookEventName": hook.EventName(), "additionalContext": forAI}
	if title != "" && hook.Titled {
		special["sessionTitle"] = title
	}
	answer := map[string]any{"hookSpecificOutput": special}
	if len(say) > 0 {
		answer["systemMessage"] = strings.Join(say, "\n")
	}
	_ = json.NewEncoder(out).Encode(answer)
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
func askTalked(hook Input, api API) aiwire.SessionTalk {
	var reply aiwire.SessionTalk
	thread := ""
	if hook.Thread != nil {
		thread = hook.Thread(hook.Host, hook.SessionID)
	}
	session := aiwire.TalkedSession{
		TalkedCandidates: aiwire.TalkedCandidates{SessionID: hook.SessionID, JoinedMax: max(0, hook.JoinedMax)},
		Host:             hook.Host, HostSpace: HostSpace(hook.Host), ChatThread: thread,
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
