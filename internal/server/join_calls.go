package server

// 呼び出しの参加者を決める: /api/ai の呼び出しがどの参加者のものか（参加者の id か、MCP が運ぶセッション id で引く）と、最後に呼ばれた時刻・モデル・ブランチの知らせ
//
// 参加の id は MCP が X-Matomezu-Participant ヘッダで毎回添え、「参加しました」の知らせは X-Matomezu-Notice ヘッダで 1 度だけ返す（値は URL エンコード）。
// 呼び出しの参加者は、参加の id か、無ければ AI のプログラムが MCP を立てたときのセッション id（X-Matomezu-Host-Session）に結ばれた参加者で決まる
// （MCP が起動し直されて参加の id を失ったとき。ai の包みが決め、participantOf で読む）。
// 参加の id かセッション id を添えるときは、ブランチ（X-Matomezu-Branch。値は URL エンコードで、git が無い・リポジトリでない・ブランチに居ないなら空）も添える。
// 呼び出しがモデルを運ぶ AI なら、モデル（X-Matomezu-Model。値は URL エンコード）も添える。AI のプログラムのプロセス id（X-Matomezu-Host）とその範囲の印（X-Matomezu-Host-Space）は join も含めていつも添える。

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// noteCalledLocked は、参加者 id が時点 now に呼ばれたとして最後に呼ばれた時刻を進め、前に知らせてから callsAnnounceGap 以上たっていれば窓に知らせ直す
// （有効時間を過ぎていた参加者が、また生きているので、ワークルームの一覧も知らせ直す。有効時間は callsAnnounceGap より長い）。知らせ直したら true（h.mu を持って呼ぶ）
func (h *Hub) noteCalledLocked(id string, now time.Time) bool {
	n := h.participantNotes[id]
	before, _ := time.Parse(time.RFC3339Nano, n.Called)
	n.Called = calledAt(n.Called, now)
	h.participantNotes[id] = n
	if now.Sub(before) < callsAnnounceGap {
		return false
	}
	h.broadcast("participant-calls", map[string]any{"participant": id, "at": n.Called})
	h.kickRooms()
	return true
}

// callsAnnounceGap は、同じ参加者の最後に呼ばれた時刻を窓に知らせ直す、いちばん短い間（毎回の呼び出しで知らせが走らないように）
const callsAnnounceGap = 30 * time.Second

// ParticipantLive は参加者の id ごとの様子（participantLive。どれも無い参加者は省く）
func (h *Hub) ParticipantLive() map[string]participantLive {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := map[string]participantLive{}
	for id := range h.participantNotes {
		if l := h.liveLocked(id); !l.isZero() {
			out[id] = l
		}
	}
	return out
}

// CallerSays は、参加者が決まった /api/ai の呼び出しに、MCP が添えたもの
type CallerSays struct {
	Subagent        string // 呼び出したのがサブエージェントなら、サブエージェント自身のセッション id（違うか分からなければ空）
	Branch          string // git のブランチ（空はブランチが無い）
	BranchSent      bool   // ブランチのヘッダが付いていた（付いていなければブランチを変えない）
	Host            string // AI のプログラムのプロセス id（空なら変えない）
	HostSpace       string // Host が通じる範囲の印
	SessionPid      string // セッションと同じだけ生きるプロセスだと MCP が名乗ったプロセス id（空なら変えない）
	SessionPidSpace string // そのプロセス id が通じる範囲の印
	Model           string // 呼び出しが運んだモデル（空なら変えない）
	JoinedMax       int    // 呼び出しの結果に添えられる、参加を伝える文の字数の上限（MCP が名乗る。0 は上限なし）
	ExeReplaced     bool   // MCP を動かす本体が、起動したあとに入れ替わった（aiwire.ExeReplacedHeader）
}

// callerSays は、呼び出しのヘッダから MCP が添えたものを読む
func callerSays(header http.Header) CallerSays {
	says := CallerSays{Host: header.Get(aiwire.HostHeader), HostSpace: header.Get(aiwire.HostSpaceHeader), Subagent: header.Get(aiwire.CallSubagentHeader), SessionPid: header.Get(aiwire.SessionPidHeader), SessionPidSpace: header.Get(aiwire.SessionPidSpaceHeader), ExeReplaced: header.Get(aiwire.ExeReplacedHeader) != ""}
	if n, err := strconv.Atoi(header.Get(aiwire.JoinedMaxHeader)); err == nil && n > 0 {
		says.JoinedMax = n
	}
	if v := header.Get(aiwire.ModelHeader); v != "" {
		if m, err := url.QueryUnescape(v); err == nil {
			says.Model = m
		}
	}
	if v, ok := header[aiwire.BranchHeader]; ok {
		says.BranchSent = true
		if len(v) > 0 {
			if b, err := url.QueryUnescape(v[0]); err == nil {
				says.Branch = b
			}
		}
	}
	return says
}

// ParticipantCalls は参加者の id ごとの、最後に呼ばれた時刻
func (h *Hub) ParticipantCalls() map[string]string {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make(map[string]string, len(h.participantNotes))
	for id, n := range h.participantNotes {
		if n.Called != "" {
			out[id] = n.Called
		}
	}
	return out
}

// Called は、参加者が決まった /api/ai の呼び出しを常駐だけが持つ参加者の記録に残し、その参加者が参加（joined）していて、まだ伝えていなければ、
// 1 度だけ返す「参加しました」の知らせ（伝えたと印を付ける）を返す。参加が済んでいない（要求中か準備中）id は何も残さず、知らせも返さない。
// 表に無い id（外された・断られた・キャンセルされた）には、その記録があれば 1 度だけ、訳を言う知らせを返す（departure.go）。
// id が空なら何もしない。最後に呼ばれた時刻は、前に知らせてから callsAnnounceGap 以上たっていたときだけ窓に知らせる。
// サブエージェントの呼び出し（says.Subagent）には、親の会話に宛てた知らせを渡さず、残しておく。
// says のブランチ・AI のプログラムのプロセス id・モデル・MCP の本体の入れ替わりも、参加が済んだ参加者にだけ残す。ブランチかモデルか入れ替わりが変わったら、すぐに置き場所に書いて窓に知らせる
func (h *Hub) Called(id string, says CallerSays, now time.Time) string {
	if id == "" {
		return ""
	}
	records, err := h.records()
	if err != nil {
		return ""
	}
	rooms, err := h.workrooms()
	if err != nil {
		return ""
	}
	var report string
	defer func() { h.recordModel(id, report) }()
	if says.Subagent != "" {
		// モデルは親の会話と違うことがあり、MCP のプロセスもサブエージェントごとに立つことがある（その終わりは親の会話の終わりでなく、動くフォルダのブランチも親の会話の物とは限らない）
		says.Model, says.SessionPid, says.SessionPidSpace = "", "", ""
		says.Branch, says.BranchSent = "", false
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range records {
		if s.ID != id {
			continue
		}
		n := h.participantNotes[id]
		if !s.accepted() || !n.ready() {
			return ""
		}
		announceCall := h.noteCalledLocked(id, now)
		n = h.participantNotes[id]
		moved := says.BranchSent && n.Branch != says.Branch // ブランチかモデルか、MCP の本体の入れ替わりが変わった
		if moved {
			n.Branch = says.Branch
		}
		if says.Model != "" && n.Model != says.Model {
			n.takeModel(says.Model, nil)
			report = n.Model
			moved = true
		}
		if says.Subagent == "" && n.MCPExeReplaced != says.ExeReplaced {
			n.MCPExeReplaced = says.ExeReplaced
			moved = true
		}
		if says.Host != "" {
			p := aiProgram{says.Host, says.HostSpace}.over(n.program())
			n.Host, n.HostSpace = p.Host, p.Space
		}
		if says.SessionPid != "" {
			if says.SessionPid != n.SessionPid || says.SessionPidSpace != n.SessionPidSpace {
				n.Ended = false // 新しいプロセスを名乗った（会話を開き直した）
			}
			n.SessionPid, n.SessionPidSpace = says.SessionPid, says.SessionPidSpace
		}
		h.participantNotes[id] = n
		h.stallMovedLocked(id, true) // MCP が常駐を呼ぶのはMCP 公開ツールを使ったときだけ（stall.go）
		// 呼ばれたので、切れた通り道で生きていないとはしない（時刻で決める）
		if _, lost := h.wakeLostAt[id]; lost {
			delete(h.wakeLostAt, id)
			h.noteWakesLocked()
		}
		if moved {
			h.announceLive(id)
		}
		if announceCall || moved {
			if err := h.putParticipantNotes(); err != nil {
				fmt.Fprintln(os.Stderr, "could not save the last call of participant", id, ":", err)
			}
		}
		// サブエージェントの呼び出しには、親の会話に宛てた知らせを渡さない（渡すと、親の会話に渡らないまま渡し終えた事になる）
		if says.Subagent != "" {
			return ""
		}
		// キューの AI 間メッセージも、この呼び出しの結果で渡す（watch.go。起こす知らせの通り道で先に渡った物はキューに無い）
		notices := h.takeCallLines(id)
		if !n.Told {
			report = n.Model
			joined := h.shortMarkedHeld(h.joinedTextHeld(s, rooms, says.JoinedMax))
			n.Told, n.JoinedReply = true, h.heldReplyHeld(h.checksReplies[id], joined, now)
			h.participantNotes[id] = n
			if err := h.putParticipantNotes(); err != nil {
				n.Told, n.JoinedReply = false, nil
				h.participantNotes[id] = n
				return strings.Join(notices, "\n")
			}
			notices = append([]string{joined}, notices...)
		}
		h.participantNotes[id] = n
		return strings.Join(notices, "\n")
	}
	// 表に無い参加者: 外れた・断られた・キャンセルされた記録があれば、1 度だけ伝える（departure.go）
	return h.replyDepartureHeld(h.departureOfParticipantHeld(id), says.Subagent, now)
}

// declinedText は、利用者が参加の要求を断ったと、AI の次の呼び出しの結果で伝える文
const declinedText = "The user declined your request to join matomezu. Tell the user, and do not ask again unless the user asks."

// ai は /api/ai の口を包む。合言葉を確かめたあと（auth）、呼び出しの参加者を決め（participantOf で読む）、ブランチ・AI のプログラムのプロセス id のヘッダを読んで
// 常駐だけが持つ参加者の記録を更新し、知らせがあれば呼び出しの結果のヘッダに付ける。
// 参加者は、参加の id のヘッダか、無ければ AI のプログラムが MCP を立てたときのセッション id のヘッダに結ばれた参加者（SessionParticipant。
// MCP が起動し直されて、join で受けた参加の id を失ったとき）。呼び出しを運んだ会話のヘッダと参加の id があれば、その id がほかの会話に結ばれていれば外す（CallParticipant。参加を新しい会話へ移したあとの、前の会話の呼び出し）。
// 呼び出しを運んだ会話のヘッダがあって参加の id が無ければ（MCP がその会話の参加者を知らない）、その会話だけで引く（ConversationParticipant。同じプロセスの、参加していない会話の呼び出しを、参加者の物にしない）
func (o Options) ai(h http.HandlerFunc) http.Handler {
	return o.auth(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get(aiwire.ParticipantHeader)
		call := r.Header.Get(aiwire.CallSessionHeader)
		if call != "" && id != "" {
			id = o.Hub.CallParticipant(id, call)
		} else if id == "" {
			p := aiProgram{r.Header.Get(aiwire.HostHeader), r.Header.Get(aiwire.HostSpaceHeader)}
			if call != "" {
				id = o.Hub.ConversationParticipant(call, p)
			} else {
				id = o.Hub.SessionParticipant(r.Header.Get(aiwire.HostSessionHeader), p)
			}
		}
		r = r.WithContext(context.WithValue(r.Context(), participantKey{}, id))
		says := callerSays(r.Header)
		if says.Subagent == "" {
			says.Subagent = o.Hub.subagentOfCall(r.Header.Get(aiwire.CallToolUseHeader))
		}
		notice := o.Hub.Called(id, says, time.Now())
		if id == "" {
			// 誰にも結ばれていない会話: そのセッションの参加者が外れていれば、1 度だけ伝える（MCP が起動し直して参加の id を失った会話。departure.go）
			session := call
			if session == "" {
				session = r.Header.Get(aiwire.HostSessionHeader)
			}
			notice = o.Hub.DepartedSession(session, says.Subagent)
		}
		if notice != "" {
			w.Header().Set(aiwire.NoticeHeader, url.QueryEscape(o.Hub.shortMarked(notice)))
		}
		refusal := o.Hub.fullRequest(r)
		if refusal == "" && id != "" {
			w = &titledWriter{ResponseWriter: w, title: func() string { return o.Hub.ParticipantWorkTitle(id) }}
		}
		recording := o.recording(id, r)
		if refusal == "" && streamedPatterns[r.Pattern] {
			if !recording {
				h(w, r)
				return
			}
			head := &headWriter{ResponseWriter: w}
			o.recorded(id, r, func() (int, []byte) { return head.code, head.head }, func() { h(head, r) })
			return
		}
		short := &shortWriter{ResponseWriter: w, hub: o.Hub, values: shortenedPatterns[r.Pattern]}
		answer := func() {
			if refusal != "" {
				http.Error(short, "ambiguous-id: "+refusal, http.StatusBadRequest)
				return
			}
			h(short, r)
		}
		if recording {
			o.recorded(id, r, func() (int, []byte) { return short.code, short.body.Bytes() }, answer)
		} else {
			answer()
		}
		short.finish()
	})
}

// titledWriter は、呼び出しの参加者の作業名を、答えを書き始めるとき（呼び出しで行った事のあと）に見出しに添える ResponseWriter
type titledWriter struct {
	http.ResponseWriter
	title func() string
	done  bool
}

func (t *titledWriter) put() {
	if t.done {
		return
	}
	t.done = true
	if title := t.title(); title != "" {
		t.Header().Set(aiwire.WorkTitleHeader, url.QueryEscape(title))
	}
}

func (t *titledWriter) WriteHeader(code int) {
	t.put()
	t.ResponseWriter.WriteHeader(code)
}

func (t *titledWriter) Write(b []byte) (int, error) {
	t.put()
	return t.ResponseWriter.Write(b)
}

// Unwrap は、包んだ ResponseWriter（http.ResponseController が使う）
func (t *titledWriter) Unwrap() http.ResponseWriter { return t.ResponseWriter }

// Flush は、包んだ ResponseWriter が Flusher なら流す（長く待つ口のため）
func (t *titledWriter) Flush() {
	t.put()
	if f, ok := t.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// participantKey は、ai の包みが決めた呼び出しの参加者を、request の context に置く鍵
type participantKey struct{}

// participantOf は、ai の包みが決めた呼び出しの参加の id（無ければ空）
func participantOf(r *http.Request) string {
	id, _ := r.Context().Value(participantKey{}).(string)
	return id
}

// actorOfParticipantHeld は、参加者 id の AI のアクター: 参加が確定していれば、入っているワークルームの id。
// 確定していなければ、無い（core は参加が確定していない AI として扱う）。h.mu を持って呼ぶ
func (h *Hub) actorOfParticipantHeld(id string) *engine.Actor {
	actor := &engine.Actor{Kind: "ai"}
	if id == "" || !h.participantNotes[id].ready() {
		return actor
	}
	var participant participantRecord
	entry, ok := h.recordTables[h.roles["participants"]][id]
	if !ok || json.Unmarshal(entry.body, &participant) != nil {
		return actor
	}
	if participant.State == stateJoined {
		actor.Workroom = participant.Workroom
	}
	return actor
}

// CallParticipant は、会話 session が運んだ呼び出しの参加者の id: 参加の id id が、ほかの会話に結ばれていなければそれ（参加の要求の前で、まだどの会話にも結ばれていなくてもそれ）。
// ほかの会話に結ばれていれば（その会話から参加者が移った。rebindReplaced）、session に結ばれた参加者（sessionParticipantHeld）。プロセス id では引かない（1 つのプロセスがいくつもの会話を持つ）
func (h *Hub) CallParticipant(id, session string) string {
	records, err := h.records()
	if err != nil {
		return id
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if id != "" {
		bound := h.participantNotes[id].SessionID
		if bound == session {
			return id
		}
		// 外れて、常駐だけが持つ記録が消えたあと（settleNotes）は、外れた記録の会話を見る
		i := h.departureOfParticipantHeld(id)
		if bound == "" && (i < 0 || len(h.departures[i].Sessions) == 0 || slices.Contains(h.departures[i].Sessions, session)) {
			return id
		}
	}
	return h.sessionParticipantHeld(records, session)
}

// SessionParticipant は、セッション id session が結ばれた参加者の id（無ければ、AI のプログラムのプロセス id host の参加者。hostParticipantHeld）。受け入れ済みで準備中でない参加者が、ちょうど 1 人のときだけ返す（ほかは空。
// フックは会話に出た link の参加者のどれにも同じセッション id を結ぶので、1 人に決まらなければ選ばない）。
// 返すときは、送り先エッジを、この呼び出しの AI のプログラム p とセッション id に書き直す（起動し直した AI のプログラムは、プロセス id が変わる）。
// 今その参加者に届く起こす知らせの通り道があれば書き直さない（wakeReachKept。/clear のあとに立て直した MCP は新しいセッション id を添えるが、Claude Code の monitor は立てたときのセッション id を名乗り続ける）
func (h *Hub) SessionParticipant(session string, p aiProgram) string {
	return h.callerIn(session, p, true)
}

// ConversationParticipant は、呼び出しを運んだ会話 session に結ばれた参加者の id（SessionParticipant と同じだが、プロセス id では引かない:
// 呼び出しごとに会話を名乗る AI のプログラム p は、1 つのプロセスがいくつもの会話を持ち、参加していない会話もある）
func (h *Hub) ConversationParticipant(session string, p aiProgram) string {
	return h.callerIn(session, p, false)
}

// callerIn は、SessionParticipant と ConversationParticipant の中身。byProgram なら、session に結ばれた参加者が無いとき、プロセス id で引く。
// プロセス id で引いた参加者が session の会話をもう離れていて（LeftSessions）、送り先エッジが同じプログラムなら、送り先エッジのセッション id は書き直さない:
// session は MCP を立てたときの古い会話の物で、通り道を立てた会話の物とは限らない（常駐を起動し直して通り道が開き直される前の呼び出しで書き直すと、開き直した通り道が届かなくなる）
func (h *Hub) callerIn(session string, p aiProgram, byProgram bool) string {
	if session == "" {
		return ""
	}
	records, err := h.records()
	if err != nil {
		return ""
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	found := h.sessionParticipantHeld(records, session)
	byHost := found == "" && byProgram
	if byHost {
		found = h.hostParticipantHeld(records, p)
	}
	if found == "" {
		return ""
	}
	n := h.participantNotes[found]
	if byHost && n.WakeSession != "" && p.is(n.wakeTarget()) && slices.Contains(n.LeftSessions, session) {
		session = n.WakeSession
	}
	if target := p.over(n.wakeTarget()); (target != n.wakeTarget() || n.WakeSession != session) && !h.wakeReachKept(found) {
		n.WakeHost, n.WakeHostSpace, n.WakeSession = target.Host, target.Space, session
		logWake("participant %s is reached at host %q, space %q, session %q (call)", found, p.Host, p.Space, session)
		h.participantNotes[found] = n
		h.noteWakesLocked()
		if err := h.putParticipantNotes(); err != nil {
			fmt.Fprintln(os.Stderr, "could not save the wake target of participant", found, ":", err)
		}
		h.signalWakes(found)
	}
	return found
}

// hostParticipantHeld は、参加者 records のうち、AI のプログラム p（aiProgram.is）の、受け入れ済みで準備中でない参加者の id（p のプロセス id が空か、無いか、2 人以上なら空。h.mu を持って呼ぶ）。
// MCP を立てたあとに会話のセッションが変わり（再開した AI のプログラムで /clear したなど）、フックが参加者をプロセス id で新しいセッションに移したとき、
// MCP を立て直していなければ、MCP が添えるセッション id は古いままなので、プロセス id で引く。
// 1 つの会話だけの別のプロセスを名乗った参加者（heldApartFrom）は引かない: p はほかの会話も持つので、参加していない会話の呼び出しがその参加者になる
func (h *Hub) hostParticipantHeld(records []participantRecord, p aiProgram) string {
	if p.Host == "" {
		return ""
	}
	found := ""
	for _, s := range records {
		if n := h.participantNotes[s.ID]; !p.is(n.program()) || n.heldApartFrom(p) || !s.accepted() || !n.ready() {
			continue
		}
		if found != "" {
			return ""
		}
		found = s.ID
	}
	return found
}

// sessionParticipantHeld は、参加者 records のうち、会話のセッション session に結んだ、受け入れ済みで準備中でない参加者の id（無いか、2 人以上なら空。h.mu を持って呼ぶ）
func (h *Hub) sessionParticipantHeld(records []participantRecord, session string) string {
	found := ""
	for _, s := range records {
		if n := h.participantNotes[s.ID]; n.SessionID != session || !s.accepted() || !n.ready() {
			continue
		}
		if found != "" {
			return ""
		}
		found = s.ID
	}
	return found
}

// workroomRefusal は、参加者 id の AI がワークルームに入っていなければ、その断りの理由 not-joined と文 notJoined
func (h *Hub) workroomRefusal(id, notJoined string) (reason, detail string) {
	h.mu.Lock()
	actor := h.actorOfParticipantHeld(id)
	h.mu.Unlock()
	if actor.Workroom == "" {
		return "not-joined", notJoined
	}
	return "", ""
}
