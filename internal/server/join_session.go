package server

// 参加者と会話のセッションを結ぶ: join の MCP かフックが運ぶセッション id とプロセス id を参加者に結び、参加を伝えたかの印を持つ

import (
	"fmt"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// noteJoinHost は参加者 id の常駐だけが持つ参加者の記録に、作業フォルダに Git のリポジトリがあるかを書き（noteRepositoryLocked）、
// join の頼みに MCP が添えた AI のプログラムのプロセス id と、それが MCP を立てたときのセッション id を、
// 送り先エッジとして書く（どれも空なら、送り先エッジは書かない。プロセスが替わるとフックが移す。followHost）。要求中の間も残す（受け入れ・断りの知らせの送り先エッジ。watch.go）。セッション id の結び直し（Host）には使わない。
// MCP がセッションのプロセスを名乗っていれば、退室の見張りの宛てとしてその id と範囲の印も書く
func (h *Hub) noteJoinHost(id string, req JoinRequest) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.noteRepositoryLocked(id, req.Repository)
	if req.Host == "" && req.HostSession == "" && req.SessionPid == "" {
		return
	}
	n := h.participantNotes[id]
	if req.Host != "" || req.HostSession != "" {
		p := aiProgram{req.Host, req.HostSpace}.over(n.wakeTarget())
		n.WakeHost, n.WakeHostSpace = p.Host, p.Space
		n.WakeSession = req.HostSession
		logWake("participant %s is reached at host %q, session %q (join)", id, req.Host, req.HostSession)
	}
	if req.SessionPid != "" {
		n.SessionPid, n.SessionPidSpace, n.Ended = req.SessionPid, req.SessionPidSpace, false
	}
	h.participantNotes[id] = n
	h.noteWakesLocked()
}

// noteRepositoryLocked は、参加者 id の記録に、join の頼みに MCP が添えた、作業フォルダに Git のリポジトリがあるかを書き、変われば窓に知らせる。
// 頼みに無い・知らない値なら、分からないに戻す（前の頼みの値を残さない。h.mu を持って呼ぶ）
func (h *Hub) noteRepositoryLocked(id, repository string) {
	if repository != aiwire.RepositoryFound && repository != aiwire.RepositoryNone {
		repository = ""
	}
	n := h.participantNotes[id]
	if n.Repository == repository {
		return
	}
	n.Repository = repository
	h.participantNotes[id] = n
	h.announceLive(id)
}

// noteSession は参加者 id の常駐だけが持つ参加者の記録に、join で MCP が運んだセッション id を結ぶ（空なら何もしない）。
// 運んだ AI は準備中にならないので、窓に知らせる
func (h *Hub) noteSession(id, sessionID string) {
	if sessionID == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.bindSession(id, sessionID, boundByJoin, aiProgram{})
	h.broadcast("participant-ready", map[string]any{"participant": id})
	h.kickRooms()
	h.noteWakesLocked()
}

// program は、参加者の記録 n の AI のプログラム（Host と範囲の印）
func (n participantNote) program() aiProgram {
	return aiProgram{n.Host, n.HostSpace}
}

// sessionProgram は、参加者の記録 n の MCP が、セッションと同じだけ生きるプロセスとして名乗ったプロセス（id と範囲の印。名乗っていなければ id が空）
func (n participantNote) sessionProgram() aiProgram {
	return aiProgram{n.SessionPid, n.SessionPidSpace}
}

// rebindsTo は、AI のプログラム p で会話のセッションが替わったとき、参加者の記録 n を新しいセッションへ移すか:
// p で結ばれた参加者（join でセッション id を運んだ参加者は除く）か、join でセッション id を運んだが、MCP が p をセッションと同じだけ生きるプロセスとして名乗った
// （AI のプログラムが会話を 1 つずつしか持たない）参加者
func (n participantNote) rebindsTo(p aiProgram) bool {
	if n.BoundBy == boundByJoin {
		return p.is(n.sessionProgram())
	}
	return p.is(n.program())
}

// heldApartFrom は、参加者の記録 n が、join でセッション id を運び、AI のプログラム p とは別のプロセスを、セッションと同じだけ生きるプロセスとして名乗ったか
// （Codex の app-server のように、p がいくつもの会話を持ち、会話ごとに MCP を立てる）
func (n participantNote) heldApartFrom(p aiProgram) bool {
	return n.BoundBy == boundByJoin && n.SessionPid != "" && !p.is(n.sessionProgram())
}

// wakeTarget は、参加者の記録 n の送り先エッジの AI のプログラム（WakeHost と範囲の印）
func (n participantNote) wakeTarget() aiProgram {
	return aiProgram{n.WakeHost, n.WakeHostSpace}
}

// bindSession は、参加者 id にセッション id sessionID を、結んだ所 by で結ぶ。AI のプログラム p のプロセス id が分かれば、それも書く。
// そのセッションについてフックが先に知らせたモデルとコンテキストの量を覚えていれば、参加者の記録に移す。覚えていなくても、同じセッションのほかの参加者が持っていれば、それを写す
// （コンテキストの量は、結ぶセッションが替わったときだけ。どちらにも無ければ前のセッションの量を消す。effort はモデルと一緒に移し、セッションが替わったら前の物を消す）。
// 窓に知らせる様子（モデルと effort と、結ばれたセッションのコンテキストの量）が変わったら窓に知らせる。置き場所には書かない（h.mu を持って呼ぶ）
func (h *Hub) bindSession(id, sessionID, by string, p aiProgram) {
	before := h.liveLocked(id)
	n := h.participantNotes[id]
	if n.SessionID != sessionID {
		h.forgetTalkLocked(id, &n, h.contextOfLocked(sessionID))
		n.Effort = ""
		delete(h.wakeAbsent, id)
	}
	h.heardContexts.forget(sessionID)
	n.SessionID = sessionID
	n.BoundBy = by
	if p.Host != "" {
		kept := p.over(n.program())
		n.Host, n.HostSpace = kept.Host, kept.Space
	}
	model, effort := "", ""
	if heard, ok := h.heardModels.get(sessionID); ok {
		model, effort = heard.model, heard.effort
		h.heardModels.forget(sessionID)
	} else {
		for other, o := range h.participantNotes {
			if other != id && o.SessionID == sessionID && o.Model != "" {
				model, effort = o.Model, o.Effort
				break
			}
		}
	}
	if model != "" {
		n.takeModel(model, &effort)
	}
	h.participantNotes[id] = n
	if !h.liveLocked(id).equal(before) {
		h.announceLive(id)
	}
	h.signalWatchSessionsLocked()
}

// rebindByHost は、AI のプログラムが p で、セッション id が sessionID でない、参加（要求）中の参加者を、セッション sessionID に移す
// （AI のプログラムが同じまま、会話のセッションだけが変わったとき。Claude Code の /clear など）。join でセッション id を運んだ参加者は移さない
// （1 つのプロセスがいくつもの会話を持つ AI のプログラムがある）。ただし、AI のプログラムが会話を 1 つずつしか持たないと名乗った参加者は移す（rebindsTo）。
// 同じプログラムかは、プロセス id と範囲の印で見る（aiProgram.is。WSL と Windows の同じプロセス id の参加者は移さない）。
// p のプロセス id か sessionID が空なら何もしない。移したか（置き場所には書かない。h.mu を持って呼ぶ）
func (h *Hub) rebindByHost(records []participantRecord, sessionID string, p aiProgram) bool {
	if sessionID == "" || p.Host == "" {
		return false
	}
	changed := false
	for _, s := range records {
		n := h.participantNotes[s.ID]
		if s.sitting() && n.SessionID != sessionID && n.rebindsTo(p) {
			h.carrySession(s.ID, sessionID, p)
			changed = true
		}
	}
	return changed
}

// rebindByThread は、まだ誰にも結ばれていないセッション sessionID と同じチャットスレッド thread の、ほかのセッションに結ばれた参加（要求）中の参加者を、
// セッション sessionID に移す（Claude Desktop の /clear のように、AI のプログラムごと替わるとき）。
// join でセッション id を運んだ参加者と、今も届く起こす知らせの通り道がある参加者（前の会話がまだ動いている）は移さない。移したか（置き場所には書かない。h.mu を持って呼ぶ）
func (h *Hub) rebindByThread(records []participantRecord, sessionID string, p aiProgram, thread string) bool {
	if thread == "" {
		return false
	}
	return h.carryToUnbound(records, sessionID, p, func(id string, n participantNote) bool {
		return n.ChatThread == thread && n.SessionID != "" && n.BoundBy != boundByJoin && h.wakeReachLocked(id) != engine.WakeReaches
	})
}

// rebindReplaced は、まだ誰にも結ばれていないセッション sessionID に、それに置き換えられたと決まった前の会話 replaces（AI の側の部品が名指したか、CarryMoved が選んだ）に結ばれた参加（要求）中の参加者を移す
// （opencode の /new と /clear、デスクトップ版 Antigravity のリフレッシュ、Grok Build のアプリの作業フォルダの移し: 1 つのプロセスがいくつもの会話を持つので、プロセス id では前の会話が分からない）。
// join でセッション id を運んだ参加者も移す: どの会話から移すかが決まっているから。同一ハブ内で WakeSession が replaces のまま残ると departure.go と衝突するため、あわせて更新する。
// 移したか（置き場所には書かない。h.mu を持って呼ぶ）
func (h *Hub) rebindReplaced(records []participantRecord, sessionID string, p aiProgram, replaces string) bool {
	if replaces == "" || replaces == sessionID {
		return false
	}
	return h.carryToUnbound(records, sessionID, p, func(_ string, n participantNote) bool {
		return n.SessionID == replaces
	}, func(id string) {
		n := h.participantNotes[id]
		if n.WakeSession == replaces {
			n.WakeSession = sessionID
			h.participantNotes[id] = n
		}
	})
}

// rebindRefreshed は、まだ誰にも結ばれていないセッション sessionID の最初の入力 prompt が、同じ AI のプログラムの参加者に貸し出した
// 会話のクリアの文（RefreshLent）と一致するとき、その参加者を前の会話から sessionID へ移す（rebindReplaced と同じく WakeSession も更新する）。
// 新会話の 1 ターン目のフックと新規会話作成の応答が前後しても競合なく引き継ぐため、CarrySession のロック内で判定する（h.mu を持って呼ぶ）
func (h *Hub) rebindRefreshed(records []participantRecord, sessionID string, p aiProgram, prompt string) bool {
	prompt = strings.TrimSpace(prompt)
	if sessionID == "" || prompt == "" || p.Host == "" {
		return false
	}
	var oldSession string
	for _, s := range records {
		if !s.sitting() {
			continue
		}
		n := h.participantNotes[s.ID]
		if n.RefreshLent.Mode != aiwire.RefreshClear || n.RefreshLent.Text != prompt {
			continue
		}
		if n.RefreshLent.Session == "" || n.RefreshLent.Session == sessionID || n.SessionID != n.RefreshLent.Session {
			continue
		}
		if !p.is(n.program()) && !p.is(n.wakeTarget()) {
			continue
		}
		oldSession = n.RefreshLent.Session
		break
	}
	if oldSession == "" {
		return false
	}
	return h.rebindReplaced(records, sessionID, p, oldSession)
}

// CarryMoved は、AI の側の部品が、作り直されたかもしれないと名乗った会話のセッション sessionID に、その記録にあった join の link の並び links のどれかで参加した
// 参加（要求）中の参加者を、前の会話から移す（Grok Build のアプリは、作業フォルダを移すと会話を新しい id で作り直し、前の会話の id を伝えない。その部品が前の会話を名指せなかったときの道。rebindReplaced）。
// 前の会話がまだ動いているかもしれない間（起こす知らせの通り道がある・切れてか常駐が起動して wakeLostGrace が過ぎていない・通り道が切れたあともツールを使っている）と、sessionID が移る前にいた会話のときと、
// 合う参加者が 1 人に決まらないときは移さない（会話の複製の記録にも、同じ link がある）
func (h *Hub) CarryMoved(sessionID string, p aiProgram, links []string) error {
	if sessionID == "" || len(links) == 0 {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	var found []string
	for _, s := range records {
		if s.sitting() && slices.ContainsFunc(links, func(link string) bool { return strings.EqualFold(link, s.Link) }) {
			found = append(found, s.ID)
		}
	}
	if len(found) != 1 {
		return nil
	}
	id := found[0]
	n := h.participantNotes[id]
	if slices.Contains(n.LeftSessions, sessionID) || h.wakeReachLocked(id) == engine.WakeReaches ||
		time.Since(h.startedAt) < wakeLostGrace || time.Since(h.wakeLostAt[id]) < wakeLostGrace ||
		h.workedSinceLostLocked(id) {
		return nil
	}
	if !h.rebindReplaced(records, sessionID, p, n.SessionID) {
		return nil
	}
	h.noteWakesLocked()
	return h.putParticipantNotes()
}

// movedQuiet は、通り道が切れたあともターンの途中だった会話を、もう動いていないとする、最後に呼ばれてからの長さ
const movedQuiet = 10 * time.Minute

// workedSinceLostLocked は、参加者 id の会話が、起こす知らせの通り道が切れたあとも動いていて、今もターンの途中と見るか（h.mu を持って呼ぶ）
func (h *Hub) workedSinceLostLocked(id string) bool {
	called, err := time.Parse(time.RFC3339Nano, h.participantNotes[id].Called)
	return err == nil && h.stalls[id].inTurn && called.After(h.wakeLostAt[id].Add(wakeLostGrace)) && time.Since(called) < movedQuiet
}

// carryToUnbound は、セッション sessionID がまだ誰にも結ばれていなければ、moves が選ぶ参加（要求）中の参加者をそのセッションへ移す。移したか（h.mu を持って呼ぶ）
func (h *Hub) carryToUnbound(records []participantRecord, sessionID string, p aiProgram, moves func(id string, n participantNote) bool, after ...func(id string)) bool {
	if sessionID == "" {
		return false
	}
	for _, s := range records {
		if s.sitting() && h.participantNotes[s.ID].SessionID == sessionID {
			return false
		}
	}
	changed := false
	for _, s := range records {
		if s.sitting() && moves(s.ID, h.participantNotes[s.ID]) {
			h.carrySession(s.ID, sessionID, p)
			for _, fn := range after {
				fn(s.ID)
			}
			changed = true
		}
	}
	return changed
}

// forgetTalkLocked は、参加者 id（記録 n）の、前のやり取りだけの覚え（コンテキストの量と、自動の判定の断り）を忘れる。
// use は、これからの会話のコンテキストの量（n は呼んだ側が書き戻す。h.mu を持って呼ぶ）
func (h *Hub) forgetTalkLocked(id string, n *participantNote, use aiwire.ContextUse) {
	n.ContextUse = use
	h.forgetDenialsLocked(id)
}

// tellAgainLocked は、参加者 id（記録 n）の AI に、参加を伝える文と watch の事を渡し直すようにする
// （前のやり取りに伝えた事は、これからの会話の AI には伝わっていない。n は呼んだ側が書き戻す。h.mu を持って呼ぶ）
func (h *Hub) tellAgainLocked(id string, n *participantNote) {
	n.Carried = true
	delete(h.watchToldAt, id)
}

// carrySession は、参加者 id を前の会話からセッション sessionID に移す（p は AI のプログラム、分からなければプロセス id が空）。
// 結んだ所は変えず、移したことを新しい会話の AI に伝える印を付ける。AI のプログラムが替わっていれば、送り先エッジも移す（followHost。h.mu を持って呼ぶ）
func (h *Hub) carrySession(id, sessionID string, p aiProgram) {
	n := h.participantNotes[id]
	left := leftSessions(n, sessionID)
	h.bindSession(id, sessionID, n.BoundBy, p)
	n = h.participantNotes[id]
	n.LeftSessions = left
	h.tellAgainLocked(id, &n)
	h.participantNotes[id] = n
	logWake("participant %s moved to session %q (host %q, space %q)", id, sessionID, p.Host, p.Space)
	h.followHost(id, sessionID, p, true)
}

// leftSessionsMax は、参加者ごとに覚える、移る前にいた会話の数の上限
const leftSessionsMax = 20

// leftSessions は、記録 n の参加者がセッション sessionID に移ったあとの、移る前にいた会話のセッション id（新しい物から。sessionID に戻ってきたら、それは入れない）
func leftSessions(n participantNote, sessionID string) []string {
	var left []string
	for _, session := range append([]string{n.SessionID, n.WakeSession}, n.LeftSessions...) {
		if session != "" && session != sessionID && !slices.Contains(left, session) && len(left) < leftSessionsMax {
			left = append(left, session)
		}
	}
	return left
}

// followHost は、セッション sessionID に結ばれた参加者 id の送り先エッジを、そのセッションを動かす AI のプログラム p に移す
// （Claude Desktop は、会話の途中で CLI を --resume で起動し直し、/clear でも CLI ごと替える。どちらもプロセス id が変わる）。
// 移すのは、p のプロセス id が分かって今の送り先エッジと違うプログラムで、今その参加者に届く起こす知らせの通り道が無く、送り先エッジのセッションが sessionID か空か、前の会話から移したところか、AI のプログラムが今そのセッションを開いていると伝えたところ（moved）のときだけ
// （端末の /clear は同じプロセスのまま、起こす知らせの通り道は AI のプログラムを立てたときのセッション id で開いているので、移すと届かなくなる）。
// p が今の送り先エッジと同じプログラムで、送り先エッジに範囲の印が無ければ、印だけ書き足す。
// 移すときは、古いプロセスで退室の見張りをしないよう、セッションと同じだけ生きるプロセスの印を消す（次の MCP の呼び出しが名乗り直す）。h.mu を持って呼ぶ
func (h *Hub) followHost(id, sessionID string, p aiProgram, moved bool) {
	n := h.participantNotes[id]
	if p.Host == "" {
		return
	}
	if p.is(n.wakeTarget()) {
		if n.WakeHostSpace == "" && p.Space != "" {
			n.WakeHostSpace = p.Space // 同じプログラムの、記録に無かった範囲の印を書き足す
			h.participantNotes[id] = n
		}
		return
	}
	if (!moved && n.WakeSession != "" && n.WakeSession != sessionID) || h.wakeReachKept(id) {
		return
	}
	n.moveWakeTarget(p, sessionID)
	h.participantNotes[id] = n
	logWake("participant %s is reached at host %q, space %q, session %q", id, p.Host, p.Space, sessionID)
	h.noteWakesLocked()
	h.signalWakes(id)
}

// moveWakeTarget は、送り先エッジを AI のプログラム p とセッション session に移す。古いプロセスで退室の見張りをしないよう、セッションと同じだけ生きるプロセスの印を消す
func (n *participantNote) moveWakeTarget(p aiProgram, session string) {
	n.Host, n.HostSpace = p.Host, p.Space
	n.WakeHost, n.WakeHostSpace, n.WakeSession = p.Host, p.Space, session
	n.SessionPid, n.SessionPidSpace, n.Ended = "", "", false
}

// wakeReachKept は、参加者 id の送り先エッジを、書き直さずに残すか: 今その送り先エッジに届く起こす知らせの通り道がある（h.mu を持って呼ぶ）
func (h *Hub) wakeReachKept(id string) bool {
	return h.wakeReachLocked(id) == engine.WakeReaches
}

// keepsProgram は、会話と同じだけ生きる元の本体がまだ終わっておらず、別の本体 p に会話を譲れないか
func (n participantNote) keepsProgram(p aiProgram) bool {
	return n.sessionProgram().is(n.program()) && !p.is(n.program()) && !n.Ended && !sessionEndedNote(n)
}

// followHosts は、セッション sessionID に結ばれた参加（要求）中の参加者の送り先エッジを、AI のプログラム p に移す（followHost）。移したか（置き場所には書かない。h.mu を持って呼ぶ）
func (h *Hub) followHosts(records []participantRecord, sessionID string, p aiProgram) bool {
	if sessionID == "" || p.Host == "" {
		return false
	}
	changed := false
	for _, s := range records {
		if !s.sitting() || h.participantNotes[s.ID].SessionID != sessionID {
			continue
		}
		if h.participantNotes[s.ID].keepsProgram(p) {
			continue
		}
		before := h.participantNotes[s.ID].wakeTarget()
		h.followHost(s.ID, sessionID, p, false)
		changed = changed || h.participantNotes[s.ID].wakeTarget() != before
	}
	return changed
}

// CarrySession は、ターンの始まりに、会話のセッション sessionID（AI のプログラム p、チャットスレッドの id thread）へ参加者を移す: 同じプロセスの参加者（rebindByHost）と、
// 誰にも結ばれていなければ、同じチャットスレッドの参加者（rebindByThread）か、AI の側の部品が置き換えられたと名指した前の会話 replaces の参加者（rebindReplaced）か、
// 会話のクリアの文 prompt に一致する参加者（rebindRefreshed）。結ばれた参加者の送り先エッジも host に移す（followHosts）。
// 利用者トリガートークの数え直し（UserTalkedIn）より前に呼ぶ（移した参加者のラリーも数え直す）
func (h *Hub) CarrySession(sessionID string, p aiProgram, thread, replaces, prompt string) error {
	if sessionID == "" {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := h.rebindByHost(records, sessionID, p)
	changed = h.rebindByThread(records, sessionID, p, thread) || changed
	changed = h.rebindReplaced(records, sessionID, p, replaces) || changed
	changed = h.rebindRefreshed(records, sessionID, p, prompt) || changed
	changed = h.followHosts(records, sessionID, p) || changed
	if !changed {
		return nil
	}
	h.noteWakesLocked()
	return h.putParticipantNotes()
}

// NoteChatThread は、セッション sessionID に結ばれた参加（要求）中の参加者に、チャットスレッドの id thread を覚えさせる（空なら何もしない。変われば置き場所に書く）
func (h *Hub) NoteChatThread(sessionID, thread string) error {
	if sessionID == "" || thread == "" {
		return nil
	}
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := false
	for _, s := range records {
		n := h.participantNotes[s.ID]
		if s.sitting() && n.SessionID == sessionID && n.ChatThread != thread {
			n.ChatThread = thread
			h.participantNotes[s.ID] = n
			changed = true
		}
	}
	if !changed {
		return nil
	}
	return h.putParticipantNotes()
}

// ParticipantReady は、準備中でない参加者の id（窓が、受け入れ済みの参加者の準備中を見分ける）
func (h *Hub) ParticipantReady() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []string{}
	for id, n := range h.participantNotes {
		if n.ready() {
			out = append(out, id)
		}
	}
	slices.Sort(out)
	return out
}

// settleNotes は参加者の表に無い常駐だけが持つ参加者の記録を捨て、常駐だけが持つ参加者の記録を置き場所に書く
func (h *Hub) settleNotes() error {
	records, err := h.records()
	if err != nil {
		return err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	known := map[string]bool{}
	for _, s := range records {
		known[s.ID] = true
	}
	for id := range h.participantNotes {
		if !known[id] {
			delete(h.participantNotes, id)
			delete(h.checksReplies, id)
			delete(h.refreshReady, id)
			delete(h.compacting, id)
			delete(h.clearing, id)
		}
	}
	return h.putParticipantNotes()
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
