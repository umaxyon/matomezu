package server

// 起こす知らせの通り道（wakeLine）: AI のプログラムごとの通り道を開け閉めし、参加者に届く通り道と、届く道の様子（wakeState）を決める。知らせの決まりは watch.go

import (
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// wakeLine は、AI のプログラム 1 つの、起こす知らせの通り道。キューに入った合図を ready で受ける
type wakeLine struct {
	id            int64           // 通り道の番号（貸した知らせの結果を見分ける）
	program       aiProgram       // AI のプログラム（プロセス id とその範囲の印。分からなければ空）
	session       string          // AI のプログラムが立てたときのセッション id（分からなければ空）
	laterSessions map[string]bool // 同じ AI のプログラムが、立てたあとに動かした会話のセッション id（NoteLaterSession）。Hub の programSessions の物を、同じプログラムの通り道で分け持つ
	limits        WakeLimits      // 受け取る側が名乗った流し方
	sessionsSent  bool            // sessions=1 の通り道に 1 度でも参加中セッション一覧を流したか
	lastSessions  []string        // sessions=1 の通り道に最後に流した参加中セッション一覧（同じ並びなら流し直さない）
	ready         chan struct{}   // 送り先のキューに何か入った・参加中セッション一覧が変わりうる合図（1 つだけ持つ）
	closed        chan struct{}   // 通り道を外した（常駐を止めるとき）
}

// startedProgram は、通り道を開いた AI のプログラム 1 つの見分け（プログラムと、立てたときのセッション id）。
// 立てたときのセッション id も入るので、使い回されたプロセス id のほかの AI のプログラムとは分かれる
type startedProgram struct {
	program aiProgram
	session string
}

// programSessions は、AI のプログラム 1 つが、立てたあとに動かした会話のセッション id と、通り道を初めて開いた時
type programSessions struct {
	sessions map[string]bool
	at       time.Time
}

// programSessionsMax は、後の会話を覚えておく AI のプログラムの数の上限（超えたら、今開いた通り道の無い物を古い順に忘れる）
const programSessionsMax = 256

// WakeLimits は、受け取る側が名乗る流し方（0 は上限なし・間なし）
type WakeLimits struct {
	MaxLine     int           // 1 行の上限（UTF-16 の長さ）。超える行は改行で分ける
	MaxNotice   int           // 1 回の知らせの上限（UTF-16 の長さ。分けた改行も数える）
	Gap         time.Duration // 知らせと知らせの間
	Breaks      bool          // 改行を含む知らせを 1 つの知らせで受ける（AI 間メッセージは、送り手の行と本文の行に分けて流す）
	Ahead       bool          // 貸した知らせの結果を待たずに、続きの知らせも流す（受け取る側は、会話に入ったかが分かるまで結果を返さない。AI のターンの間は入らない）
	Sessions    bool          // この通り道に届く参加中の会話のセッション id 一覧を event: sessions で流す（sessions=1）
	ClearIn     string        // 会話のクリアのあとの会話（aiwire.ClearInSame なら同じ会話のまま空になる。空なら別の会話になる。clearIn=...）
	ClearListed bool          // 会話のクリアは、同じ AI のプログラムがクリアできると伝えたセッション（clearable.go）だけでできる（clearListed=1）
	Refresh     []string      // この通り道が受けられるリフレッシュリクエストのやり方（aiwire.RefreshClear・RefreshCompact。refresh=...）
}

// shape は、知らせ text のうち 1 行の上限を超える行を、改行で分けた文。字の途中では分けない（上限より長い字は 1 字で 1 行）。
// 続きの行の頭には、知らせの頭にならない印を付ける（印も上限に数える。上限が印より短ければ 1 字ずつ）
func (lim WakeLimits) shape(text string) string {
	if lim.MaxLine <= 0 {
		return text
	}
	var parts []string
	for line := range strings.SplitSeq(text, "\n") {
		head, width := "", lim.MaxLine
		start, used := 0, 0
		for at, r := range line {
			n := utf16.RuneLen(r)
			if at > start && used+n > width {
				parts = append(parts, head+line[start:at])
				head, width = aiwire.NoHeadMark, max(lim.MaxLine-utf16Len(aiwire.NoHeadMark), 1)
				start, used = at, 0
			}
			used += n
		}
		parts = append(parts, head+line[start:])
	}
	return strings.Join(parts, "\n")
}

// fits は、行 line が 1 回の知らせに入るか
func (lim WakeLimits) fits(line string) bool {
	return lim.MaxNotice <= 0 || utf16Len(lim.shape(line)) <= lim.MaxNotice
}

// utf16Len は、s の UTF-16 の長さ（JS の文字列の長さ。絵文字などは 1 字で 2）
func utf16Len(s string) int {
	n := 0
	for _, r := range s { // 壊れた UTF-8 は U+FFFD（1 単位）に読む
		n += utf16.RuneLen(r)
	}
	return n
}

// OpenWakesWith は、プロセス id host（その範囲の印 hostSpace、立てたときのセッション id session）の AI の、起こす知らせの通り道を、受け取る側が名乗った流し方 limits でつなぐ。
// その会話に結ばれた参加者で、届く通り道の無い者の送り先エッジを、この通り道に移す（followLine）。溜まっていた知らせがあれば合図する
func (h *Hub) OpenWakesWith(host, hostSpace, session string, limits WakeLimits) *wakeLine {
	h.mu.Lock()
	defer h.mu.Unlock()
	records, err := h.participantsHeld()
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not read the participants for the wake line:", err)
	}
	h.wakeLineSeq++
	w := &wakeLine{id: h.wakeLineSeq, program: aiProgram{host, hostSpace}, session: session, limits: limits, ready: make(chan struct{}, 1), closed: make(chan struct{})}
	if host != "" && session != "" {
		w.laterSessions = h.programSessionsLocked(startedProgram{aiProgram{host, hostSpace}, session})
	}
	if h.wakeLines == nil {
		h.wakeLines = map[*wakeLine]struct{}{}
	}
	followed := h.followLineLocked(records, w)
	h.wakeLines[w] = struct{}{}
	w.ready <- struct{}{}
	logWake("line %d opened: host %q, session %q", w.id, host, session)
	h.noteWakesLocked()
	if followed {
		if err := h.putParticipantNotes(); err != nil {
			fmt.Fprintln(os.Stderr, "could not save the wake targets moved to line", w.id, ":", err)
		}
	}
	return w
}

// followLineLocked は、これから開く通り道 w の会話（立てたときのセッション id）に結ばれた、参加（要求）中で準備中でない参加者のうち、今届く通り道の無い者の送り先エッジを、
// w の AI のプログラムとセッション id に移す。会話を移したあと、別のプロセスが通り道を開き直しても、次のターンを待たずに知らせが届く。
// 送り先エッジが w と同じプログラムなら、w の後の会話（laterSessions）に結ばれた参加者も、セッション id だけを移す（送り先エッジが、通り道の届かない古い会話のまま残っていても届く）。
// Windows などでプロセス id が分からなくても、今の会話のセッション id が合えば移し、古いプロセスの印を消す。
// セッション id が空なら何もしない。移したか（置き場所には書かない。h.mu を持って呼ぶ）
func (h *Hub) followLineLocked(records []participantRecord, w *wakeLine) bool {
	if w.session == "" {
		return false
	}
	changed := false
	for _, s := range records {
		n := h.participantNotes[s.ID]
		later := w.laterSessions[n.SessionID] && w.program.is(n.wakeTarget())
		if !s.sitting() || !n.ready() || (n.SessionID != w.session && !later) || w.reaches(n) || h.wakeReachKept(s.ID) {
			continue
		}
		if n.SessionID == w.session {
			if n.keepsProgram(w.program) {
				continue
			}
			n.moveWakeTarget(w.program, w.session)
		} else {
			n.WakeSession = w.session // プログラムは同じなので、退室の見張りの印は残す
		}
		h.participantNotes[s.ID] = n
		logWake("participant %s is reached at host %q, space %q, session %q (line %d)", s.ID, w.program.Host, w.program.Space, w.session, w.id)
		changed = true
	}
	return changed
}

// CloseWakes は、起こす知らせの通り道を外し、貸していた知らせを戻す
func (h *Hub) CloseWakes(w *wakeLine) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closeWakesLocked(w)
}

func (h *Hub) closeWakesLocked(w *wakeLine) {
	if _, ok := h.wakeLines[w]; !ok {
		return
	}
	delete(h.wakeLines, w)
	for id, c := range h.clearing {
		c.lines = slices.DeleteFunc(c.lines, func(l *wakeLine) bool { return l == w })
		if len(c.lines) == 0 {
			delete(h.clearing, id)
			h.signalWakes(id)
		}
	}
	close(w.closed)
	logWake("line %d closed", w.id)
	for _, lines := range h.wakeAbsent {
		delete(lines, w.id)
	}
	defer h.noteWakesLocked()
	for id, q := range h.wakeQueue {
		returned := false
		for i := range q {
			if q[i].lentTo == w.id || q[i].heldBy == w.id {
				q[i].lentTo, q[i].lentWith, q[i].heldBy = 0, 0, 0
				returned = true
				h.signalWakes(id)
			}
		}
		if returned {
			h.dropReturnedHeld(id)
		}
	}
}

// dropStaleAbsentLocked は、absent の印のうち、参加者が消えた物と、通り道がその参加者に届かなくなった物を消す（h.mu を持って呼ぶ）
func (h *Hub) dropStaleAbsentLocked() {
	reaching := map[int64]*wakeLine{}
	for l := range h.wakeLines {
		reaching[l.id] = l
	}
	for id, lines := range h.wakeAbsent {
		n, ok := h.participantNotes[id]
		for line := range lines {
			if l := reaching[line]; !ok || l == nil || !l.reaches(n) {
				delete(lines, line)
			}
		}
		if len(lines) == 0 {
			delete(h.wakeAbsent, id)
		}
	}
}

// reaches は、参加者の記録 n の送り先エッジに、通り道 l が合うか。AI のプログラム（プロセス id と範囲の印。aiProgram.is）かセッション id の少なくとも一方が両方で分かって等しく、
// もう一方は、両方で分かっていれば等しい（Windows では、AI のプログラムまでたどれない watch がある）。
// 通り道のセッション id は、立てたときの物か、そのあとに同じ AI のプログラムが動かした会話の物（laterSessions）のどれかが等しければよい
func (l *wakeLine) reaches(n participantNote) bool {
	host := l.program.is(n.wakeTarget())
	session := l.session != "" && (l.session == n.WakeSession || l.laterSessions[n.WakeSession])
	hostOK := l.program.Host == "" || n.WakeHost == "" || host
	sessionOK := l.session == "" || n.WakeSession == "" || session
	return (host || session) && hostOK && sessionOK
}

// wakeReachLocked は、参加者 id に、起こす知らせを渡せる通り道がつながっているか（engine.WakeReaches・engine.WakeNone）。
// 準備中の参加者と、その会話が無い（absent）と答えた通り道と、出ていないセッション（offscreen.go）は数えない（h.mu を持って呼ぶ）
func (h *Hub) wakeReachLocked(id string) string {
	n := h.participantNotes[id]
	if !n.ready() {
		return engine.WakeNone
	}
	for l := range h.wakeLines {
		if h.lendsTo(l, n) && !h.wakeAbsent[id][l.id] {
			return engine.WakeReaches
		}
	}
	return engine.WakeNone
}

// wakeLostGrace は、つながっていた通り道が切れてから、戻らなければ生きていない（engine.WakeLost）とするまでの猶予。
// watch は切れると数秒でつなぎ直し、常駐を立て直したときも全部の通り道を開き直すので、その間は眠らせない
const wakeLostGrace = 10 * time.Second

// wakeState は、参加者 id の起こす知らせの通り道の様子（wakeStateLocked）
func (h *Hub) wakeState(id string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.wakeStateLocked(id, time.Now())
}

// wakeStateLocked は、参加者 id の起こす知らせの通り道の様子（engine.WakeEnded・WakeReaches・WakeLost・WakeNone）。
// 会話が終わった（sessionEndedNote）なら、通り道より先に ended。出ていないと伝えられたセッション（offscreen.go）なら lost。生きているかは、これを engine.ParticipantAlive に渡して決める（h.mu を持って呼ぶ）
func (h *Hub) wakeStateLocked(id string, now time.Time) string {
	n := h.participantNotes[id]
	if !n.ready() {
		return engine.WakeNone
	}
	if n.Ended {
		return engine.WakeEnded
	}
	if sessionEndedNote(n) {
		// 一度終わったと見たら覚える（同じプロセス id が別のプロセスに使い回されても戻らない。新しいプロセスを名乗ったら消す）
		n.Ended = true
		h.participantNotes[id] = n
		return engine.WakeEnded
	}
	if h.offscreenLocked(n, now) {
		return engine.WakeLost // 出ていないセッション（offscreen.go）は、通り道が切れて戻らないのと同じ
	}
	if h.wakeReachLocked(id) == engine.WakeReaches {
		return engine.WakeReaches
	}
	if at, ok := h.wakeLostAt[id]; ok && now.Sub(at) >= wakeLostGrace {
		return engine.WakeLost
	}
	return engine.WakeNone
}

// noteWakesLocked は、起こす知らせの通り道の様子（wakeStateLocked）の変わった参加者を窓に知らせ（participant-live）、自分のワークルームの一覧を作り直させる。
// つながっていた通り道が切れたら時点を覚え、猶予のあとにもう一度見る。消えた参加者と、届かなくなった（起こす先を結び直した）通り道の absent の印は消す（h.mu を持って呼ぶ）
func (h *Hub) noteWakesLocked() {
	h.dropStaleAbsentLocked()
	now := time.Now()
	changed := false
	for id := range h.participantNotes {
		reaches := h.wakeReachLocked(id) == engine.WakeReaches
		switch {
		case reaches:
			delete(h.wakeLostAt, id)
			delete(h.watchToldAt, id)
		case h.wakeShown[id] == engine.WakeReaches:
			if h.wakeLostAt == nil {
				h.wakeLostAt = map[string]time.Time{}
			}
			h.wakeLostAt[id] = now
			time.AfterFunc(wakeLostGrace, h.recheckWakes)
		}
		state := h.wakeStateLocked(id, now)
		modes := h.refreshModesLocked(id)
		stateChanged := state != h.wakeShown[id] && !(state == engine.WakeNone && h.wakeShown[id] == "")
		modesChanged := !slices.Equal(modes, h.refreshShown[id])
		if !stateChanged && !modesChanged {
			continue
		}
		if stateChanged {
			if h.wakeShown == nil {
				h.wakeShown = map[string]string{}
			}
			if state == engine.WakeNone {
				delete(h.wakeShown, id)
			} else {
				h.wakeShown[id] = state
			}
		}
		if modesChanged {
			if h.refreshShown == nil {
				h.refreshShown = map[string][]string{}
			}
			if len(modes) == 0 {
				delete(h.refreshShown, id)
			} else {
				h.refreshShown[id] = modes
			}
		}
		h.announceLive(id)
		changed = true
	}
	// 通り道が切れて held の印が外れたときなど、様子が変わらなくても数は変わる
	h.noteWaitingWakesLocked(slices.Collect(maps.Keys(h.participantNotes))...)
	for id := range h.wakeShown {
		if _, ok := h.participantNotes[id]; !ok {
			delete(h.wakeShown, id)
		}
	}
	for id := range h.refreshShown {
		if _, ok := h.participantNotes[id]; !ok {
			delete(h.refreshShown, id)
		}
	}
	for id := range h.waitingShown {
		if _, ok := h.participantNotes[id]; !ok {
			delete(h.waitingShown, id)
		}
	}
	for id := range h.wakeLostAt {
		if _, ok := h.participantNotes[id]; !ok {
			delete(h.wakeLostAt, id)
		}
	}
	for id := range h.watchToldAt {
		if _, ok := h.participantNotes[id]; !ok {
			delete(h.watchToldAt, id)
		}
	}
	if changed {
		h.kickRooms()
	}
	h.signalWatchSessionsLocked()
}

// refreshModesLocked は、参加者 id が受けられるリフレッシュリクエストのやり方（フックが名乗ったやり方と、
// 届いている通り道が名乗ったやり方の和集合。clearListed の通り道の会話のクリアは、伝えられたセッションだけ。固定順・重複なし。準備中か終わったセッションなら空。h.mu を持って呼ぶ）
func (h *Hub) refreshModesLocked(id string) []string {
	n := h.participantNotes[id]
	if !n.ready() || n.Ended {
		return nil
	}
	var modes []string
	add := func(m string) {
		if (m == aiwire.RefreshClear || m == aiwire.RefreshCompact) && !slices.Contains(modes, m) {
			modes = append(modes, m)
		}
	}
	for _, m := range n.RefreshModes {
		add(m)
	}
	for l := range h.wakeLines {
		if len(l.limits.Refresh) > 0 && h.lendsTo(l, n) && !h.wakeAbsent[id][l.id] {
			for _, m := range l.limits.Refresh {
				if m == aiwire.RefreshClear && l.limits.ClearListed && !h.clearableLocked(l.program, n.SessionID, time.Now()) {
					continue
				}
				add(m)
			}
		}
	}
	slices.Sort(modes)
	return modes
}

// signalWatchSessionsLocked は、参加中セッション一覧を受ける通り道（sessions=1）に、見直す合図を送る（h.mu を持って呼ぶ）
func (h *Hub) signalWatchSessionsLocked() {
	for l := range h.wakeLines {
		if l.limits.Sessions {
			select {
			case l.ready <- struct{}{}:
			default:
			}
		}
	}
}

// nextWatchSessions は、sessions=1 を名乗った通り道 l に流す、その通り道に届く参加中の会話のセッション id 一覧（前回から変わっていなければ ok が偽）。
// 受け入れ済みで準備中でなく、セッションが終わっていない参加者の SessionID を重複なく並べ替えて返す（h.mu を持たずに呼ぶ）
func (h *Hub) nextWatchSessions(l *wakeLine) ([]string, bool) {
	if !l.limits.Sessions {
		return nil, false
	}
	joined := h.joinedParticipants()
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.wakeLines[l]; !ok {
		return nil, false
	}
	seen := map[string]bool{}
	sessions := []string{}
	for id := range joined {
		n := h.participantNotes[id]
		if !n.ready() || n.Ended || n.SessionID == "" || !l.reaches(n) {
			continue
		}
		if !seen[n.SessionID] {
			seen[n.SessionID] = true
			sessions = append(sessions, n.SessionID)
		}
	}
	slices.Sort(sessions)
	if l.sessionsSent && slices.Equal(l.lastSessions, sessions) {
		return nil, false
	}
	l.sessionsSent = true
	l.lastSessions = sessions
	return sessions, true
}

// recheckWakes は、通り道の様子を見直す（猶予が過ぎたときと、参加者の見回り。h.mu を持たずに呼ぶ）
func (h *Hub) recheckWakes() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.noteWakesLocked()
}

// programSessionsLocked は、AI のプログラム p の後の会話の集まり（無ければ作る。上限を超えたら、開いた通り道の無いプログラムを古い順に忘れる。h.mu を持って呼ぶ）
func (h *Hub) programSessionsLocked(p startedProgram) map[string]bool {
	if got, ok := h.programSessions[p]; ok {
		return got.sessions
	}
	if h.programSessions == nil {
		h.programSessions = map[startedProgram]programSessions{}
	}
	open := map[startedProgram]bool{}
	for l := range h.wakeLines {
		open[startedProgram{l.program, l.session}] = true
	}
	for len(h.programSessions) >= programSessionsMax {
		var oldest *startedProgram
		for q, s := range h.programSessions {
			if !open[q] && (oldest == nil || s.at.Before(h.programSessions[*oldest].at)) {
				oldest = &q
			}
		}
		if oldest == nil {
			break
		}
		delete(h.programSessions, *oldest)
	}
	got := programSessions{sessions: map[string]bool{}, at: time.Now()}
	h.programSessions[p] = got
	h.saveProgramSessionsLocked()
	return got.sessions
}

// NoteLaterSession は、AI のプログラム from が今セッション sessionID の会話を動かしているとフックが知らせたとき、
// 通り道を開いたことのある、from と同じプログラム（aiProgram.is。WSL と Windows の同じプロセス id は別）で、立てたときのセッション id の違う物に、
// sessionID を後の会話として覚えさせる（programSessions）。通り道が切れてつなぎ直しても、同じプログラムの通り道は同じ物を分け持つ。
// 使い回されたプロセス id の前のプログラムにも覚えさせるが、その通り道はもう開かないので、届く先は変わらない。
// 会話を切り替えても通り道が同じなら、切り替え先のセッション id で参加した者にも知らせを届ける。
// 覚えさせたら、届くかの変わりを窓に知らせ、その会話の参加者に溜まった知らせを流させる。from のプロセス id か sessionID が空なら何もしない。
// フックの知らせを受けたら、参加者を移すより前に呼ぶ
func (h *Hub) NoteLaterSession(sessionID string, from aiProgram) {
	if sessionID == "" || from.Host == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	added := false
	for p, got := range h.programSessions {
		if !from.is(p.program) || p.session == sessionID || got.sessions[sessionID] {
			continue
		}
		got.sessions[sessionID] = true
		logWake("program of host %q, space %q, session %q also reaches session %q (a later conversation)", p.program.Host, p.program.Space, p.session, sessionID)
		added = true
	}
	if !added {
		return
	}
	h.saveProgramSessionsLocked()
	h.noteWakesLocked()
	for id, n := range h.participantNotes {
		if n.WakeSession == sessionID {
			h.signalWakes(id)
		}
	}
}
