// Package agenthook は、AI のフックの、AI のプログラムごとの部品（clients/<AI の名前>）が共に使う処理: フックの入力を読み、常駐に伝え、常駐の答えをフックの答えの形にする。
// AI の種類を知らない。常駐・matomezu run・ADE・git には直に触らず、渡された関数を使う
package agenthook

// AI のフックの標準入力の JSON と、フックが常駐を呼ぶ口の型

import (
	"encoding/json"
	"io"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// EffortSetting は、フックの標準入力の effort
type EffortSetting struct {
	Level string `json:"level"`
}

// Input はフックの標準入力の JSON のうち、使う所
type Input struct {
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
	EffortSetting  EffortSetting              `json:"effort"`           // ツールを使い終えた・ターンが終わったフックの、モデルの effort（Claude Code と、opencode の部品のモデルの知らせ。effort の無いモデルなら無い）
	Host           string                     `json:"-"`                // AI のプログラムのプロセス id（フックが --host で渡す）
	Woken          bool                       `json:"-"`                // 起こす知らせで始まったターン（フックが --woken で渡す。渡せない AI のプログラムは、その AI の事情で入力から見分ける。Ports.Prompt。知らせをそのまま入力の道で受ける AI のプログラムは、talked に添える入力を常駐が照らす）
	Titled         bool                       `json:"-"`                // FormatHook の答えに sessionTitle を書くか（それを読む AI のプログラムだけ。知らない項目のある JSON を断る AI がある）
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
	Update UpdateReport `json:"-"`
	// PartMismatch は、AI ごとの部品が、それを動かすこの matomezu より新しい事（話しかけに添える。常駐が受けなければ、フックが自分で AI に伝える。新しくなければ nil）
	PartMismatch *aiwire.PartMismatch `json:"-"`
	// WakesStopped は、起こす知らせが会話に届かないままだと AI に伝える文（会話に参加者が結ばれているときだけ足す。空なら伝えない）
	WakesStopped string `json:"-"`
	// JoinedMax は、フックが AI に渡せる、参加を伝える文の字数の上限（話しかけに添えて名乗る。常駐が収める。0 は上限なし）
	JoinedMax int `json:"-"`
	// ChecksReplies は、AI ごとの部品が、呼び出しの結果に載せた知らせが AI に渡ったかをターンの終わりに確かめる（コンテキストの量に添えて名乗る。CheckReplies）
	ChecksReplies bool `json:"-"`
	// Effort は、AI ごとの部品が読んだ、モデルの effort（nil は分からない。空は effort の無いモデル）
	Effort *string `json:"-"`
	// JoinedApart は、参加を伝える文をターンごとの文と分けて答える（--format split の joined。参加を伝える文を別に持ち続ける部品が --joined=split で名乗る）
	JoinedApart bool `json:"-"`
}

// UpdateReport は、会話が読み込んだ AI ごとの部品（プラグイン）が、今入っている物より古いかの知らせ。
// Fix は直し方（reload: 会話の部品が自分で読み直す、restart: 起動し直さないと入らない。古くない・分からないなら空）、Installed は今入っている物の印（同じ更新を 2 度数えないため）
type UpdateReport struct {
	Fix       string
	Installed string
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
