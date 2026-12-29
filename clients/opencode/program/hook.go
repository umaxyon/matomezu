package program

import (
	"bytes"
	"encoding/json"
	"io"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// Hooks は、opencode のプラグインが呼ぶフックの中身と、それが使う常駐への口（入口が組み立てる。テストで差し替える）
type Hooks struct {
	agenthook.Ports
}

// Prompt は、ターンの始まりのフック
func (h Hooks) Prompt(out io.Writer, hook agenthook.Input, told agenthook.Talk) {
	h.WriteTalked(out, hook, h.Annotations(hook.SessionID), agenthook.FormatSplit, told)
}

// AfterCompact は、会話のコンパクトのあと: コンパクトされたと常駐に知らせ、渡し直す参加を伝える文を、hook prompt --joined=split の答えの joined に入れて出す（無ければ何も出さない）
func (h Hooks) AfterCompact(out io.Writer, hook agenthook.Input) {
	if text := h.Compacted(hook.SessionID, 0); text != "" {
		_ = json.NewEncoder(out).Encode(agenthook.TalkedSplit{Joined: text})
	}
}

// ContextUse は、プラグインが応答ごとに渡す量（標準入力 stdin）を、会話の id で知らせる
func (h Hooks) ContextUse(stdin io.Reader) {
	var in struct {
		SessionID string `json:"session_id"`
		Used      int64  `json:"used"`
		Limit     int64  `json:"limit"`
	}
	if json.NewDecoder(io.LimitReader(stdin, 1<<20)).Decode(&in) != nil {
		return
	}
	h.SendContextUse(agenthook.Input{SessionID: in.SessionID}, func(agenthook.Input) aiwire.ContextUse { return agenthook.WithScale(in.Used, in.Limit) })
}

// ToolUsed は、会話（サブエージェントの中なら、一番上の会話と agent_id）がツールを使い終えた事を知らせる
func (h Hooks) ToolUsed(hook agenthook.Input) { h.sendEvent(hook, "PostToolUse") }

// TurnEnded は、会話のターンが終わった事を、会話のフォルダ cwd の git から読んだ事を添えて知らせる
func (h Hooks) TurnEnded(hook agenthook.Input) { h.sendEvent(hook, "Stop") }

// sendEvent は、フックのイベント name を知らせる（コンテキストの量は、応答ごとに ContextUse が知らせる）
func (h Hooks) sendEvent(hook agenthook.Input, name string) {
	hook.HookEventName, hook.ContextUseApart = name, true
	h.SendContextUse(hook, nil)
}

// Model は、会話のモデルと effort を知らせ、常駐が受け取ったら {"sent":true} を書く（書かなければ、プラグインが次のモデルの呼び出しで送り直す）
func (h Hooks) Model(out io.Writer, hook agenthook.Input) {
	hook.Effort = &hook.EffortSetting.Level
	if h.SendModel(hook) {
		_ = json.NewEncoder(out).Encode(map[string]bool{"sent": true})
	}
}

// Edit は、標準入力 stdin の会話 session_id（cwd はそのフォルダ）が編集したファイル paths の worktree を常駐に知らせ、AI に渡す文を {notice} で書く
func (h Hooks) Edit(out io.Writer, stdin io.Reader) {
	b, err := io.ReadAll(io.LimitReader(stdin, 1<<20))
	if err != nil {
		return
	}
	hook := agenthook.ReadInput(bytes.NewReader(b))
	var in struct {
		Paths []string `json:"paths"`
	}
	_ = json.Unmarshal(b, &in)
	if notice := h.WorktreeEditNotice(hook, in.Paths); notice != "" {
		line, _ := json.Marshal(map[string]string{"notice": notice})
		_, _ = out.Write(line)
	}
}

// Offscreen は、標準入力 stdin の、画面に出ていない会話の集まり sessions を、opencode のサーバーのプロセス id host と一緒に常駐に伝える
func (h Hooks) Offscreen(stdin io.Reader, host string) {
	var in struct {
		Sessions []string `json:"sessions"`
	}
	if json.NewDecoder(stdin).Decode(&in) != nil {
		return
	}
	api := h.API(aiwire.OffscreenPath)
	if api == nil {
		return
	}
	body, _ := json.Marshal(aiwire.Offscreen{Host: host, HostSpace: agenthook.HostSpace(host), Sessions: append([]string{}, in.Sessions...)})
	_, _ = api(body)
}
