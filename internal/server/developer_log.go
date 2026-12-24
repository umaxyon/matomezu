package server

// 実行ログ: 利用者の設定（role が developer-log）が入の間だけ、全部の参加者の MCP 公開ツールの呼び出しとその結末を、新しい developerLogMax 件までメモリに持つ。
// 設定を切るか、常駐を起動し直すと消える。1 件の形と足す入口は、呼び出しの記録（recorded_calls.go）と同じ物を使い、持つ所は分ける（試験の記録を、ほかの参加者の呼び出しで押し出さない）。
// 引数の中身は、断られた・失敗した呼び出しの、断られたアクションの分だけ持つ（利用者の文章が入りうるため）。
// 窓には「足した」ことだけを知らせ、中身は画面を開いた窓が読む。ビジターの窓・AI・プラグイン API には出さない

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strconv"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

const (
	developerLogMax     = 1000 // 持つ呼び出しの数（超えたら古い物から消す）
	developerLogArgsMax = 4000 // 持つ引数の字数の上限（超えたら途中で切る）
)

// loggedCall は、実行ログの 1 件: 呼び出しと、その参加者のワークルームの名前（呼んだときの物。参加していなければ空）、
// 止めた認可ステップの id、断られた・失敗したアクションの引数（JSON の文。上限で切ったら ArgsCut）
type loggedCall struct {
	recordedCall
	Workroom   string `json:"workroom,omitempty"`
	Permission string `json:"permission,omitempty"`
	Args       string `json:"args,omitempty"`
	ArgsCut    bool   `json:"argsCut,omitempty"`
}

// callExtras は、呼び出しのうち実行ログだけが持つ物
type callExtras struct {
	permission string
	args       string
	argsCut    bool
}

// developerLog は、実行ログの持ち物。epoch は消すたびに変わる番号（窓が、続きを読めるかを見る）。settings は、on を決めた利用者の設定の本文
type developerLog struct {
	on       bool
	settings string
	known    bool
	epoch    int64
	calls    []loggedCall
}

// DeveloperLog は、窓に答える実行ログ: 入か・呼び出し（古い順。After より後の物だけ）・今の warning
type DeveloperLog struct {
	On       bool             `json:"on"`
	Epoch    int64            `json:"epoch"`
	Calls    []loggedCall     `json:"calls"`
	Warnings []engine.Warning `json:"warnings"`
}

// developerLogOnHeld は、実行ログが入か（利用者の設定の本文が前と変わったときだけエンジンに聞く）。切れていれば、持っていた物を消す（h.mu を持って呼ぶ）
func (h *Hub) developerLogOnHeld() bool {
	l := &h.developerLog
	if l.known && l.settings == string(h.settings) {
		return l.on
	}
	on, err := h.engine.DeveloperLogOn(h.settings)
	if err != nil {
		fmt.Fprintln(os.Stderr, "engine: could not read whether the developer log is on:", err)
		on = false
	}
	if !on || !l.known {
		h.clearDeveloperLogHeld()
	}
	l.known, l.settings, l.on = true, string(h.settings), on
	return on
}

// clearDeveloperLogHeld は、持っている呼び出しを全部消す（h.mu を持って呼ぶ）
func (h *Hub) clearDeveloperLogHeld() {
	h.developerLog.calls = nil
	h.developerLog.epoch = max(h.developerLog.epoch+1, time.Now().UnixMilli()) // 時刻から始めるので、前に動いていた常駐の番号とも重ならない
}

// tellDeveloperLogHeld は、実行ログ（呼び出しか、窓の warning）が変わったことを、入なら窓に知らせる（ビジターの窓には送らない。h.mu を持って呼ぶ）
func (h *Hub) tellDeveloperLogHeld() {
	if h.developerLogOnHeld() {
		h.broadcast("developer-log", map[string]any{})
	}
}

// logCallHeld は、参加者 id（参加していなければ空）の呼び出し call を実行ログに足し、窓に知らせる（切れていれば何もしない。h.mu を持って呼ぶ）
func (h *Hub) logCallHeld(id string, call recordedCall, extras callExtras) {
	if !h.developerLogOnHeld() {
		return
	}
	h.recordedCallSeq++
	call.Seq = h.recordedCallSeq
	l := &h.developerLog
	l.calls = append(l.calls, loggedCall{recordedCall: call, Workroom: h.loggedRoomHeld(id), Permission: extras.permission, Args: extras.args, ArgsCut: extras.argsCut})
	if over := len(l.calls) - developerLogMax; over > 0 {
		l.calls = slices.Clone(l.calls[over:])
	}
	h.tellDeveloperLogHeld()
}

// loggedRoomHeld は、参加者 id のワークルームの名前（参加していなければ空。h.mu を持って呼ぶ）
func (h *Hub) loggedRoomHeld(id string) string {
	if room := h.actorOfParticipantHeld(id).Workroom; room != "" {
		return h.roomNameHeld(room)
	}
	return ""
}

// DeveloperLogSince は、実行ログのうち番号 after より後の呼び出しと、今の warning。epoch が今と違えば（消したか、常駐を起動し直した）全部を答える
func (h *Hub) DeveloperLogSince(epoch, after int64) DeveloperLog {
	out := DeveloperLog{Calls: []loggedCall{}, Warnings: []engine.Warning{}}
	h.mu.Lock()
	out.On = h.developerLogOnHeld()
	out.Epoch = h.developerLog.epoch
	if epoch != out.Epoch {
		after = 0
	}
	for _, c := range h.developerLog.calls {
		if c.Seq > after {
			out.Calls = append(out.Calls, c)
		}
	}
	h.mu.Unlock()
	if out.On {
		out.Warnings = append(out.Warnings, h.Warnings()...)
	}
	return out
}

// ClearDeveloperLog は、持っている呼び出しを全部消し、窓に知らせる（利用者が画面で消したとき）
func (h *Hub) ClearDeveloperLog() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.clearDeveloperLogHeld()
	h.tellDeveloperLogHeld()
}

// developerLogArgs は、断られた・失敗した perform の頼み asked のうち、断られたアクション（番号 at。分からなければ、1 つだけ頼んだときのその 1 つ）の引数の、字下げした文
func developerLogArgs(asked []json.RawMessage, at *int) (args string, cut bool) {
	i := 0
	if at != nil {
		i = *at
	} else if len(asked) != 1 {
		return "", false
	}
	if i < 0 || i >= len(asked) || len(asked[i]) == 0 {
		return "", false
	}
	var lines bytes.Buffer
	if json.Indent(&lines, asked[i], "", "  ") != nil {
		return "", false
	}
	args = cutRunes(lines.String(), developerLogArgsMax)
	return args, len(args) < lines.Len()
}

// readDeveloperLog は、画面が実行ログを読む口（GET /api/developer-log?epoch=&after=）
func (o Options) readDeveloperLog(w http.ResponseWriter, r *http.Request) {
	number := func(name string) int64 {
		n, _ := strconv.ParseInt(r.URL.Query().Get(name), 10, 64) // 無いか読めなければ 0（全部を読む）
		return n
	}
	writeJSON(w, o.Hub.DeveloperLogSince(number("epoch"), number("after")))
}

// clearDeveloperLog は、画面が実行ログを消す口（POST /api/developer-log/clear）
func (o Options) clearDeveloperLog(w http.ResponseWriter, _ *http.Request) {
	o.Hub.ClearDeveloperLog()
	writeJSON(w, struct{}{})
}
