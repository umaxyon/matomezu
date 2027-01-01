package desktop

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// CallMarks は、フックが会話を書き足した呼び出しに付ける、1 回きりの印の置き場。
// フックが動かなかった呼び出しに AI がほかの会話の id を書いても、MCP はその会話の呼び出しと取り違えない
// （AI の書き間違いを防ぐ物で、AI がわざと印のファイルを作るのは防がない）
type CallMarks struct {
	Dir string // 印ごとのファイルを置くフォルダ（空なら印を付けられず、MCP は呼び出しを断る）
}

// callMarkKey は、CallArg に添える印の名前
const callMarkKey = "mark"

// callMarkFor は、使われなかった印を残しておく長さ（許可を待つ呼び出しがあるので、短くしない）
const callMarkFor = 24 * time.Hour

// put は、フックが書き足す会話 call を書き留め、印を添えた物を返す
func (m CallMarks) put(call map[string]string) map[string]string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	mark := hex.EncodeToString(b[:])
	raw, _ := json.Marshal(call)
	agentio.HoldText(m.Dir, mark, string(raw))
	call[callMarkKey] = mark
	return call
}

// Take は、呼び出しに添えられた call の印を使い切り、フックが書き留めた会話を返す（印が無いか使い済みなら、会話の無い {}）
func (m CallMarks) Take(call json.RawMessage) json.RawMessage {
	none := json.RawMessage(`{}`)
	var given map[string]any
	if json.Unmarshal(call, &given) != nil {
		return none
	}
	mark, _ := given[callMarkKey].(string)
	if b, err := hex.DecodeString(mark); err != nil || len(b) != 16 {
		return none
	}
	if kept := agentio.TakeText(m.Dir, mark); json.Valid([]byte(kept)) {
		return json.RawMessage(kept)
	}
	return none
}

func (m CallMarks) dropOld() { agentio.DropHeldTexts(m.Dir, callMarkFor) }
