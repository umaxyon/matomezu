package server

// AI の呼び出しの記録: 役 recorded-calls の種類のレコードが在る間だけ、そのレコードの参加者の MCP 公開ツールの呼び出しと、その結末（通った・断られた・失敗した）をメモリに持つ。
// レコードが消えるか、常駐を起動し直すと消える。同じ入口が、実行ログ（developer_log.go）にも足す。常駐に届いた呼び出しは ai の包みが、MCP の中で断られて届かなかった呼び出しは MCP が知らせた物（aiwire.RefusedPath）が足す。
// 常駐が答えたあとに MCP が断った物（答えが長すぎるなど）は、通ったとする。窓だけに知らせる（ビジターの窓には渡さない）

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

const (
	recordedCallsMax = 300                           // 1 つのレコードに持つ呼び出しの数（超えたら古い物から消す）
	recordedTextMax  = 600                           // 断りの説明と読んだ先の字数の上限
	recordedToolMax  = 60                            // ツールの名前の字数の上限（知らない名前は AI が書いた物）
	recordedHeadMax  = 4096                          // ためずに流す口の答えのうち、結末を見るために写す頭のバイト数（断りは収まる。画像は収まらず、通ったとする）
	recordedTime     = "2006-01-02T15:04:05.000000Z" // 呼び出しの時刻の形（桁を揃え、文のまま並べられるようにする）
)

// 呼び出しの結末
const (
	callOK      = "ok"
	callRefused = "refused" // 呼び方への断り（AI が直せる物）
	callFailed  = "failed"  // matomezu の側の失敗
)

// recordedAction は、perform で頼んだアクション 1 つ（引数の中身は持たない）
type recordedAction struct {
	Action string     `json:"action"`
	On     *engine.On `json:"on,omitempty"`
}

// recordedCall は、AI の呼び出し 1 回。Tool は MCP 公開ツールの名前、Read は読んだ先（読む呼び出しの、常駐の口のパスとクエリ。通った呼び出しは readTarget が絞る）、
// Reason・Detail は断りの理由と説明、At は並べて頼んだアクションのうち断られた物の番号
type recordedCall struct {
	Seq     int64            `json:"seq"`
	Time    string           `json:"time"`
	Tool    string           `json:"tool"`
	Read    string           `json:"read,omitempty"`
	Actions []recordedAction `json:"actions,omitempty"`
	Outcome string           `json:"outcome"`
	Reason  string           `json:"reason,omitempty"`
	Detail  string           `json:"detail,omitempty"`
	At      *int             `json:"at,omitempty"`
}

// recordingOfHeld は、参加者 id の呼び出しを記録するレコードの id の並び（h.mu を持って呼ぶ）
func (h *Hub) recordingOfHeld(id string) []string {
	if id == "" {
		return nil
	}
	var out []string
	for record, entry := range h.recordTables[h.roles["recorded-calls"]] {
		var r struct {
			Participant string `json:"participant"`
		}
		if json.Unmarshal(entry.body, &r) == nil && r.Participant == id {
			out = append(out, record)
		}
	}
	return out
}

// recordsCalls は、参加者 id の呼び出しを今記録するか（試験の記録か、実行ログ）
func (h *Hub) recordsCalls(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.developerLogOnHeld() || len(h.recordingOfHeld(id)) > 0
}

// noteCall は、参加者 id の呼び出し call を、試験の記録と実行ログ（developer_log.go。extras はそこだけが持つ物）に足し、窓に知らせる（どちらも記録していなければ何もしない）
func (h *Hub) noteCall(id string, call recordedCall, extras callExtras) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.logCallHeld(id, call, extras)
	h.dropEndedCallsHeld()
	for _, record := range h.recordingOfHeld(id) {
		if h.recordedCalls == nil {
			h.recordedCalls = map[string][]recordedCall{}
		}
		h.recordedCallSeq++
		call.Seq = h.recordedCallSeq
		calls := append(h.recordedCalls[record], call)
		if over := len(calls) - recordedCallsMax; over > 0 {
			calls = append([]recordedCall{}, calls[over:]...)
		}
		h.recordedCalls[record] = calls
		h.broadcast("recorded-call", map[string]any{"record": record, "call": call})
	}
}

// dropEndedCallsHeld は、レコードが無くなった記録を消し、窓にも消すよう知らせる（h.mu を持って呼ぶ）
func (h *Hub) dropEndedCallsHeld() {
	table := h.recordTables[h.roles["recorded-calls"]]
	for record := range h.recordedCalls {
		if _, ok := table[record]; !ok {
			delete(h.recordedCalls, record)
			h.broadcast("recorded-call", map[string]any{"record": record})
		}
	}
}

// RecordedCalls は、記録の全部（在るレコードの id → 古い順の呼び出し。まだ呼び出しの無いレコードは空の並び。窓が読む）
func (h *Hub) RecordedCalls() map[string][]recordedCall {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.dropEndedCallsHeld()
	out := map[string][]recordedCall{}
	for record := range h.recordTables[h.roles["recorded-calls"]] {
		out[record] = append([]recordedCall{}, h.recordedCalls[record]...)
	}
	return out
}

// recorded は、エンドポイント(MCP) next を包み、記録する参加者 id の呼び出しなら、answered が返す答え（状態と本文）の結末を足す。ツールの名前の無い呼び出し（フックなど）は記録しない
func (o Options) recorded(id string, r *http.Request, answered func() (int, []byte), next func()) {
	call := recordedCall{Time: time.Now().UTC().Format(recordedTime), Tool: cutRunes(r.Header.Get(aiwire.ToolHeader), recordedToolMax)}
	var args []json.RawMessage
	if r.Method == http.MethodGet {
		call.Read = readTarget(r.URL, false)
	} else if r.Pattern == "POST /api/ai/perform" {
		call.Actions, args = askedActions(r)
	}
	next()
	code, body := answered()
	if bytes.Contains(body, []byte(idMarkOpen)) {
		body = []byte(o.Hub.shortMarked(string(body))) // AI に渡す文と同じに、id の印を外す
	}
	var extras callExtras
	call.Outcome, call.Reason, call.Detail, call.At, extras.permission = outcomeOf(code, body)
	if call.Outcome == callOK && r.Method == http.MethodGet {
		call.Read = readTarget(r.URL, true)
	}
	if call.Outcome != callOK {
		extras.args, extras.argsCut = developerLogArgs(args, call.At)
	}
	o.Hub.noteCall(id, call, extras)
}

// readTargetKeys は、読む口のクエリのうち、読んだ先を指す物（種類と id）。ほかの引数（検索の言葉・絞り込みの値など）には、利用者の文章が入りうる
var readTargetKeys = []string{"kind", "id", "ids", "folder", "item"}

// readTarget は、読む呼び出しの、常駐の口のパスとクエリ。targetOnly なら、クエリは読んだ先を指す物だけ（通った呼び出しには、ほかの引数を残さない）
func readTarget(u *url.URL, targetOnly bool) string {
	path, query := strings.TrimPrefix(u.EscapedPath(), "/api/ai/"), u.RawQuery
	if targetOnly {
		kept := url.Values{}
		for _, k := range readTargetKeys {
			if v, ok := u.Query()[k]; ok {
				kept[k] = v
			}
		}
		query = kept.Encode()
	}
	if query != "" {
		path += "?" + query
	}
	return cutRunes(path, recordedTextMax)
}

// recording は、参加者 id の呼び出し r を記録するか
func (o Options) recording(id string, r *http.Request) bool {
	return r.Header.Get(aiwire.ToolHeader) != "" && o.Hub.recordsCalls(id)
}

// headWriter は、答えをそのまま流しながら、状態と頭の recordedHeadMax バイトを写す ResponseWriter（ためずに流す口の結末を見る）
type headWriter struct {
	http.ResponseWriter
	code int
	head []byte
}

func (w *headWriter) WriteHeader(code int) {
	w.code = code
	w.ResponseWriter.WriteHeader(code)
}

func (w *headWriter) Write(b []byte) (int, error) {
	w.head = append(w.head, b[:min(len(b), recordedHeadMax-len(w.head))]...)
	return w.ResponseWriter.Write(b)
}

func (w *headWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// askedActions は、perform の頼み r のアクションの並びと、同じ順のその引数（読めなければ空）。本文は、あとで読めるよう戻す。
// 上限を超えた本文は、読んだ分の後ろに残りをつないで戻す（断るのは口の側）
func askedActions(r *http.Request) (actions []recordedAction, args []json.RawMessage) {
	body := r.Body
	b, err := io.ReadAll(io.LimitReader(body, maxBody))
	r.Body = struct {
		io.Reader
		io.Closer
	}{io.MultiReader(bytes.NewReader(b), body), body}
	type one struct {
		recordedAction
		Args json.RawMessage `json:"args"`
	}
	var asked struct {
		one
		Actions []one `json:"actions"`
	}
	if err != nil || json.Unmarshal(b, &asked) != nil {
		return nil, nil
	}
	list := asked.Actions[:min(len(asked.Actions), aiwire.BulkMax)]
	if len(list) == 0 {
		list = []one{asked.one}
	}
	for _, a := range list {
		actions, args = append(actions, a.recordedAction), append(args, a.Args)
	}
	return actions, args
}

// outcomeOf は、口の答え（状態 code と本文 body）の結末と、断りの理由・説明・断られたアクションの番号・止めた認可ステップの id
func outcomeOf(code int, body []byte) (outcome, reason, detail string, at *int, permission string) {
	switch code {
	case 0, http.StatusOK:
		var answer struct {
			OK         *bool  `json:"ok"`
			Reason     string `json:"reason"`
			Detail     string `json:"detail"`
			At         *int   `json:"at"`
			Permission string `json:"permission"`
			Refused    string `json:"refused"` // 作業机を読む口の断り（「理由: 説明」の形）
		}
		if json.Unmarshal(body, &answer) != nil {
			return callOK, "", "", nil, ""
		}
		if answer.Refused != "" {
			reason, detail = refusalParts(answer.Refused)
			return callRefused, reason, detail, nil, ""
		}
		if answer.OK == nil || *answer.OK {
			return callOK, "", "", nil, ""
		}
		return callRefused, answer.Reason, cutRunes(answer.Detail, recordedTextMax), answer.At, answer.Permission
	case http.StatusBadRequest, http.StatusNotFound:
		reason, detail = refusalParts(string(body))
		return callRefused, reason, detail, nil, ""
	default:
		return callFailed, "", cutRunes(strings.TrimSpace(string(body)), recordedTextMax), nil, ""
	}
}

// refusalParts は、「理由: 説明」の形の断りの文 text を分ける（理由の形でなければ、全部を説明にする）
func refusalParts(text string) (reason, detail string) {
	text = strings.TrimSpace(text)
	head, rest, found := strings.Cut(text, ": ")
	if !found || strings.ContainsAny(head, " \n") {
		return "", cutRunes(text, recordedTextMax)
	}
	return head, cutRunes(rest, recordedTextMax)
}

// cutRunes は、文 text の先頭の max 字
func cutRunes(text string, max int) string {
	if r := []rune(text); len(r) > max {
		return string(r[:max])
	}
	return text
}

// aiRefused は、MCP の中で断られて常駐に届かなかった呼び出しを受ける（POST aiwire.RefusedPath）
func (o Options) aiRefused(w http.ResponseWriter, r *http.Request) {
	var refused aiwire.Refused
	if !readJSON(w, r, &refused) {
		return
	}
	reason, detail := refusalParts(refused.Text)
	o.Hub.noteCall(participantOf(r), recordedCall{
		Time: time.Now().UTC().Format(recordedTime), Tool: cutRunes(refused.Tool, recordedToolMax), Outcome: callRefused, Reason: reason, Detail: detail,
	}, callExtras{})
	writeJSON(w, struct{}{})
}
