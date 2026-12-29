// Package agenthook は、AI のフックの、AI のプログラムごとの部品（clients/<AI の名前>）が共に使う処理: フックの入力を読み、常駐に伝え、常駐の答えをフックの答えの形にする。
// AI の種類を知らない。常駐・matomezu run・ADE・git には直に触らず、渡された関数を使う
package agenthook

// AI のフックの標準入力の JSON と、フックが常駐を呼ぶ口の型

import (
	"encoding/json"
	"io"
)

// EffortSetting は、フックの標準入力の effort
type EffortSetting struct {
	Level string `json:"level"`
}

// Input はフックの標準入力の JSON のうち、使う所
type Input struct {
	SessionID      string          `json:"session_id"`
	TurnID         string          `json:"turn_id"` // フックが走ったターンの id（Codex）
	TranscriptPath string          `json:"transcript_path"`
	HookEventName  string          `json:"hook_event_name"`  // 話しかけのフックのイベント名（答えに同じ名前を書く。無ければ UserPromptSubmit）
	Model          string          `json:"model"`            // SessionStart と、ツールを使い終えた・ターンが終わったフックのモデル
	Source         string          `json:"source"`           // SessionStart の、会話が始まった訳（compact は会話のコンパクトのあと。sourceCompact）
	ToModel        string          `json:"to_model"`         // PostModelSwitch の、切り替えた先のモデル
	Prompt         string          `json:"prompt"`           // 話しかけのフックの、ターンを始めた入力
	ToolName       string          `json:"tool_name"`        // ツールを使う前・使い終えた・許可を求めたフックの、ツールの名前
	ToolInput      json.RawMessage `json:"tool_input"`       // ツールを使い終えた・許可を求めたフックの、ツールに渡した入力
	ToolUseID      string          `json:"tool_use_id"`      // ツールを使う前のフックと、自動モードがツールの使用を断ったフックの、ツールの呼び出しの id
	ToolCallID     string          `json:"-"`                // ツールの呼び出しの id（Antigravity など、許可待ちと PostToolUse で同じ呼び出し id を持つ AI の突き合わせ用）
	Reason         string          `json:"reason"`           // 自動モードがツールの使用を断ったフックの、断ったわけ
	LastTools      []string        `json:"-"`                // ターンが終わったフックが会話の記録から読んだ、最後に使ったツールの呼び出しの id の並び（読めない部品は空）
	EffortSetting  EffortSetting   `json:"effort"`           // ツールを使い終えた・ターンが終わったフックの、モデルの effort（Claude Code と、opencode の部品のモデルの知らせ。effort の無いモデルなら無い）
	Host           string          `json:"-"`                // AI のプログラムのプロセス id（フックが --host で渡す）
	Woken          bool            `json:"-"`                // 起こす知らせで始まったターン（フックが --woken で渡す。渡せない AI のプログラムは、その部品が入力から見分ける。知らせをそのまま入力の道で受ける AI のプログラムは、talked に添える入力を常駐が照らす）
	Cwd            string          `json:"cwd"`              // AI のセッションのフォルダ
	AgentID        string          `json:"agent_id"`         // サブエージェントの中のフックなら、そのサブエージェントの id
	StopHookActive bool            `json:"stop_hook_active"` // ターンの終わりのフックが止めて続けさせた続きのターンの終わり（Claude Code）
	// ChecksReplies は、AI ごとの部品が、呼び出しの結果に載せた知らせが AI に渡ったかをターンの終わりに確かめる（コンテキストの量に添えて名乗る。CheckReplies）
	ChecksReplies bool `json:"-"`
	// ContextUseApart は、AI ごとの部品が、コンテキストの量をほかのフックで知らせる（このフックの知らせには、量も、読めない事も添えない）
	ContextUseApart bool `json:"-"`
	// Effort は、AI ごとの部品が読んだ、モデルの effort（nil は分からない。空は effort の無いモデル）
	Effort *string `json:"-"`
	// WatchFailed は、Claude Code のプラグインの mod が話しかけのフックの入力に足す、起こす知らせを受けるプログラムが立て直しても終わり続ける訳（続いていれば無い）
	WatchFailed string `json:"matomezu_watch_failed"`
}

// EventName は、フックの出力に書くイベント名（入力のイベント名。無ければ UserPromptSubmit）
func (in Input) EventName() string {
	if in.HookEventName != "" {
		return in.HookEventName
	}
	return "UserPromptSubmit"
}

// model は、フックが知らせるモデル（切り替えた先があればそれ。どちらも無ければ空）
func (in Input) model() string {
	if in.ToModel != "" {
		return in.ToModel
	}
	return in.Model
}

func ReadInput(r io.Reader) Input {
	var in Input
	// ツールのフックの入力には、ツールに渡した文や、写した画面も入る
	b, err := io.ReadAll(io.LimitReader(r, 64<<20))
	if err == nil {
		_ = json.Unmarshal(b, &in)
	}
	return in
}

// API は、フックが使う常駐のエンドポイント(MCP)の 1 つを POST で呼ぶ口（常駐が立っていなければ nil）
type API func(body []byte) ([]byte, error)
