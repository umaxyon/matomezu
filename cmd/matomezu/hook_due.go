package main

// ターンの終わりと、読み直し・リフレッシュ・引継ぎを常駐に訊くフック: 常駐が答えた事を AI のフックの形で書く。話しかけのフックの決まりは hook.go

import (
	"encoding/json"
	"fmt"
	"io"
)

// workTitle は、ターンの終わりのフック: 常駐に作業名を訊き、ADE のワークスペースの表示名に書く（何も出さない。常駐が立っていない・名前が無ければ何もしない）
func workTitle(hook hookInput, api hookAPI) {
	if api == nil || hook.SessionID == "" || hook.Rename == nil {
		return
	}
	body, _ := json.Marshal(map[string]any{"sessionId": hook.SessionID})
	out, err := api(body)
	var reply struct {
		WorkTitle string `json:"workTitle"`
	}
	if err != nil || json.Unmarshal(out, &reply) != nil || reply.WorkTitle == "" {
		return
	}
	hook.Rename(hook.Cwd, reply.WorkTitle)
}

// reloadDue は、セッション session の会話の AI ごとの部品が今自分で読み直すかを常駐に訊き、読み直すなら reload を 1 行出す（ほか・届かなければ何も出さない）
func reloadDue(out io.Writer, session string, api hookAPI) {
	if api == nil || session == "" {
		return
	}
	body, _ := json.Marshal(map[string]any{"sessionId": session})
	got, err := api(body)
	var reply struct {
		Reload bool `json:"reload"`
	}
	if err != nil || json.Unmarshal(got, &reply) != nil || !reply.Reload {
		return
	}
	fmt.Fprintln(out, "reload")
}

// refreshDue は、セッション session の AI が受けたリフレッシュリクエストの、空にしたあとに打つ文を常駐に訊いて 1 行出す（無い・届かなければ何も出さない）
func refreshDue(out io.Writer, session string, api hookAPI) {
	if api == nil || session == "" {
		return
	}
	body, _ := json.Marshal(map[string]any{"sessionId": session})
	got, err := api(body)
	var reply struct {
		Text string `json:"text"`
	}
	if err != nil || json.Unmarshal(got, &reply) != nil || reply.Text == "" {
		return
	}
	fmt.Fprintln(out, reply.Text)
}

// blockForHandoff は、セッションの AI がターンを終える前にする事（前の作業の事とノートを書いて会話を空にする頼みか、会話を空にできなかった知らせ）を常駐に訊き、
// あれば止めて続けさせる答えを keep で出す（AI のプログラムごとの答えの形）。
// 止めて続けさせたターンの終わり（stop_hook_active）は止めない（1 ターンに 1 度。利用者がそのワーカーブックを直している間は書けず、止め続けると抜けられない）。
// サブエージェント・常駐に届かない・する事が無いなら何も出さない
func blockForHandoff(out io.Writer, hook hookInput, api hookAPI, keep func(out io.Writer, reason string)) {
	if api == nil || hook.SessionID == "" || hook.AgentID != "" || hook.StopHookActive {
		return
	}
	body, _ := json.Marshal(map[string]any{"sessionId": hook.SessionID})
	got, err := api(body)
	var reply struct {
		Text string `json:"text"`
	}
	if err != nil || json.Unmarshal(got, &reply) != nil || reply.Text == "" {
		return
	}
	keep(out, reply.Text)
}
