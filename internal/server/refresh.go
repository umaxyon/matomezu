package server

import (
	"fmt"
	"net/http"
	"os"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// refreshRefused は、リフレッシュリクエスト req を、参加者 participant の頼みとして受けられないときの断り（受けられる・頼みが無いなら nil）。
// 受けるのは、結んだ会話の AI のプログラム（フックか起こす知らせの通り道）が、そのやり方ができると名乗った参加者だけ（h.mu を持って呼ぶ）
func (h *Hub) refreshRefused(req *engine.RefreshRequest, participant string) *Performed {
	if req == nil || slices.Contains(h.refreshModesLocked(participant), req.Mode) {
		return nil
	}
	if req.Mode == aiwire.RefreshCompact {
		return &Performed{OK: false, Reason: reasonRefused, Detail: "your AI program has not told matomezu that it can have its conversation compacted, so nothing was written. Your conversation is not compacted: tell the user, and go on with the rest of what you were asked without waiting for it to be compacted."}
	}
	return &Performed{OK: false, Reason: reasonRefused, Detail: "your AI program has not told matomezu that it can have its conversation cleared, so nothing was written. Your conversation is not cleared: tell the user, and go on with the rest of what you were asked without waiting for it to be cleared."}
}

// refreshDue は、受けたリフレッシュリクエストのやり方 Mode と、会話のクリアのあとの会話に打つ文 Text（コンパクトでは空。Mode が空なら頼みが無い）
type refreshDue struct {
	Mode string `json:"mode"`
	Text string `json:"text,omitempty"`
}

// keepRefresh は、受けたリフレッシュリクエスト req を参加者 participant に覚える（前の頼みは置き換える。h.mu を持って呼ぶ）。
// バルクはもう書いたので、覚えを置き場所に書けなくても断らず、覚えを前に戻して stderr に出す（書き込みは済んでいる。会話はクリアもコンパクトもされない）
func (h *Hub) keepRefresh(req *engine.RefreshRequest, participant string) {
	if req == nil || participant == "" {
		return
	}
	was := h.participantNotes[participant]
	n := was
	n.RefreshDue = refreshDue{Mode: req.Mode}
	if req.Mode == aiwire.RefreshClear {
		n.RefreshDue.Text = noticeHead + aiwire.MarkNextLines(req.Text) // AI のプログラムがクリアしたあとの新しい会話に打つ（利用者の話には数えない）
		n.HandoffAsked = nil
	}
	n.RefreshLent = refreshLent{}
	delete(h.refreshReady, participant)
	h.participantNotes[participant] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[participant] = was
		fmt.Fprintf(os.Stderr, "%s the refresh request of %s is not kept: %v\n", stamp(), participant, err)
	}
}

// NoteRefreshModes は、会話のセッション session に結んだ参加者に、その AI のプログラムが名乗った、できるリフレッシュリクエストのやり方 modes を覚える
// （名乗らなかった（空の）ときは前の名乗りのまま。置き場所に書けなければ覚えも前に戻し、次に名乗ったときに書く）
func (h *Hub) NoteRefreshModes(session string, modes []string) error {
	if len(modes) == 0 {
		return nil
	}
	id := h.joinedOfSession(session)
	if id == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n, ok := h.participantNotes[id]
	if !ok || slices.Equal(n.RefreshModes, modes) {
		return nil
	}
	was := n
	n.RefreshModes = slices.Clone(modes)
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[id] = was
		return err
	}
	h.announceLive(id)
	return nil
}

// TakeRefresh は、会話のセッション session に結んだ参加者が受けたリフレッシュリクエスト（無ければ Mode が空）。渡したら RefreshLent へ移す。
// 会話のクリアなら、クリアしたあとの会話が始まるまで残し（RefreshStarted）、クリアしたあとの新しい会話がその文で始まるターンを、知らせで始まったと見る（rememberLent）。
// 会話のコンパクトなら、部品が済んだと知らせるまで残す（RefreshCompacted）
func (h *Hub) TakeRefresh(session string) (refreshDue, error) {
	id := h.joinedOfSession(session)
	if id == "" {
		return refreshDue{}, nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	due, err := h.lendRefreshLocked(id, session, "")
	if due.Mode == aiwire.RefreshClear {
		// フックで受け取る部品でも、今の会話につながっている間は旧会話への知らせを待たせる
		for l := range h.wakeLines {
			if h.lendsTo(l, h.participantNotes[id]) && !h.wakeAbsent[id][l.id] {
				h.waitForClearLocked(id, l)
			}
		}
	}
	return due, err
}

// lendRefreshLocked は、参加者 id の RefreshDue を RefreshLent へ移して置き場所に書く（h.mu を持って呼ぶ）。
// clearIn は、受け取る通り道が名乗った、会話のクリアのあとの会話（WakeLimits.ClearIn）。書けなければノートを呼ぶ前の様子に戻し、refreshReady も残す。渡せた会話のクリアは rememberLent する
func (h *Hub) lendRefreshLocked(id, session, clearIn string) (refreshDue, error) {
	n := h.participantNotes[id]
	due := n.RefreshDue
	if due.Mode == "" {
		return refreshDue{}, nil
	}
	if due.Mode == aiwire.RefreshClear {
		due.Text = h.shortMarkedHeld(due.Text) // 貸した文と新しい会話の最初の話を突き合わせるので、縮めてから覚える
	}
	was := n
	n.RefreshDue = refreshDue{}
	n.RefreshLent = refreshLent{Mode: due.Mode, Text: due.Text, Session: session, ClearIn: clearIn}
	h.participantNotes[id] = n
	if err := h.putParticipantNotes(); err != nil {
		h.participantNotes[id] = was
		return refreshDue{}, err
	}
	delete(h.refreshReady, id)
	delete(h.clearing, id)
	delete(h.clearedInPlace, id)
	if due.Mode == aiwire.RefreshClear {
		h.rememberLent(due.Text)
	}
	return due, nil
}

// aiRefreshDue は、AI のプログラムの部品がターンの終わりに訊く、そのセッションが受けたリフレッシュリクエスト（{"mode", "text"}。無ければどちらも空。
// text は会話のクリアのときだけ。mode を読まない古い部品は、text が空なら何もしない）
func (o Options) aiRefreshDue(w http.ResponseWriter, r *http.Request) {
	var req aiwire.SessionRequest
	if !readJSON(w, r, &req) {
		return
	}
	due, err := o.Hub.TakeRefresh(req.SessionID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, aiwire.RefreshDue{Mode: due.Mode, Text: due.Text})
}

// refreshLent は、部品に渡したリフレッシュリクエストのやり方 Mode と、会話のクリアのあとに打つ文 Text と、渡したときの会話のセッション id Session と、
// 会話のクリアのあとの会話 ClearIn（aiwire.ClearInSame なら同じ会話のまま空になる。空なら別の会話になる）
type refreshLent struct {
	Mode    string `json:"mode,omitempty"`
	Text    string `json:"text"`
	Session string `json:"session"`
	ClearIn string `json:"clearIn,omitempty"`
}

// lent は、部品に渡して、まだ済んでいないリフレッシュリクエストがあるか
func (l refreshLent) lent() bool { return l.Mode != "" }

// RefreshStarted は、セッション session のターンの入力 prompt が、部品に渡した会話のクリアの文（RefreshLent）で、会話が渡したときと別なら、
// その参加者の会話は空になったと見て消す（クリアしたあとの会話は新しいセッションなので、文で参加者を引く。文はワークルームの名前を持つので、
// ほかの参加者の物と重ならない（1 つのワークルームに参加者は 1 人））。同じ会話にその文が打たれたら空にならなかったので、残して、そのターンの終わりに TurnEndDue が伝える。
// ただし、同じ会話のまま空にすると名乗った部品に渡した物なら、その文が空になった会話の最初の文なので、済んだと見て、参加を伝える文を渡し直す
// （空にならずにその文が打たれたら、部品があとから失敗を報告し、AckWatchRefresh が伝える）
func (h *Hub) RefreshStarted(session, prompt string) error {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, n := range h.participantNotes {
		if n.RefreshLent.Mode != aiwire.RefreshClear || n.RefreshLent.Text != prompt {
			continue
		}
		before := h.liveLocked(id)
		if n.RefreshLent.Session == session {
			if n.RefreshLent.ClearIn != aiwire.ClearInSame {
				return nil
			}
			h.forgetTalkLocked(id, &n, noContextUse)
			h.tellAgainLocked(id, &n)
			if h.clearedInPlace == nil {
				h.clearedInPlace = map[string]string{}
			}
			h.clearedInPlace[id] = session
		}
		n.RefreshLent = refreshLent{}
		h.participantNotes[id] = n
		if !h.liveLocked(id).equal(before) {
			h.announceLive(id)
		}
		h.signalWakes(id)
		return h.putParticipantNotes()
	}
	return nil
}

// RefreshCompacted は、会話のセッション session の会話がコンパクトされたと部品が知らせたとき、その参加者に部品へ渡した会話のコンパクトの頼みがあれば、済んだと見て消す
// （頼んだ物も、AI のプログラムが自分でした物も、部品は同じに知らせる）
func (h *Hub) RefreshCompacted(session string) error {
	id := h.joinedOfSession(session)
	if id == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n := h.participantNotes[id]
	if n.RefreshLent.Mode != aiwire.RefreshCompact {
		return nil
	}
	n.RefreshLent = refreshLent{}
	h.participantNotes[id] = n
	h.signalWakes(id)
	return h.putParticipantNotes()
}

// refreshFailedText は、部品に渡したのにクリアしたあとの会話が始まらなかったとき、ターンの終わりに AI に 1 度だけ渡す文
const refreshFailedText = "Your conversation could not be cleared after you asked for it. Tell the user, in the user's language: the conversation could not be cleared; if the amount of context matters, run /clear."

// compactFailedText は、部品に渡したのに会話のコンパクトが済んだと知らせが来ないまま次のターンが終わったとき、AI に 1 度だけ渡す文
const compactFailedText = "Your conversation could not be compacted after you asked for it. Tell the user, in the user's language: the conversation could not be compacted; if the amount of context matters, run /compact."

// watchRefreshFailedText は、watch 側（サイドカー等）が会話のクリアに失敗したとき、元の会話へ 1 度だけ送る知らせの文
const watchRefreshFailedText = noticeHead + "Your conversation could not be cleared after you asked for it. Tell the user, in the user's language: the conversation could not be cleared; start a new conversation and join matomezu again if the amount of context matters."

// watchCompactFailedText は、watch 側（サイドカー等）が会話のコンパクトに失敗したとき、会話へ 1 度だけ送る知らせの文
const watchCompactFailedText = noticeHead + compactFailedText

// watchCompactShortenedText は、頼んだ会話のコンパクトで、AI のプログラムが会話を要約できずに短く切り詰めたとき、会話へ 1 度だけ送る知らせの文
const watchCompactShortenedText = noticeHead + "You asked for your conversation to be compacted, but your AI program could not summarize it and cut it short instead. Tell the user, in the user's language: the conversation could not be summarized, so the AI program cut it short, and some details may be missing. Read again what you need for your work before you go on."

// pendingClear は、クリアを頼んだときの通り道と、その結果を待つ間のターンの様子
type pendingClear struct {
	lines  []*wakeLine
	ended  bool // 結果が来る前に、ほかの文のターンが終わった（次のターンが始まるまで）
	waited bool // ターンの終わりに、結果が来るのを 1 度待った
}

// waitForClearLocked は、クリアの間、通り道が切れるまで通常の知らせを待たせる（h.mu を持って呼ぶ）
func (h *Hub) waitForClearLocked(id string, l *wakeLine) {
	if h.clearing == nil {
		h.clearing = map[string]*pendingClear{}
	}
	if h.clearing[id] == nil {
		h.clearing[id] = &pendingClear{}
	}
	c := h.clearing[id]
	c.lines = append(c.lines, l)
}

// clearingInPlaceLocked は、参加者 id の会話を同じ会話のまま空にする頼みを、つながっている watch 側に流して結果を待っているなら、その様子（なければ nil。h.mu を持って呼ぶ）
func (h *Hub) clearingInPlaceLocked(id string) *pendingClear {
	c := h.clearing[id]
	if c == nil {
		return nil
	}
	lent := h.participantNotes[id].RefreshLent
	if lent.Mode != aiwire.RefreshClear || lent.ClearIn != aiwire.ClearInSame {
		return nil
	}
	return c
}

// compactingOnWatchLocked は、参加者 id の会話のコンパクトを、つながっている watch 側に頼んで済むのを待っているか（h.mu を持って呼ぶ）。
// つなぎが切れたら待たない（済んだ事も失敗も、もう届かないことがある）
func (h *Hub) compactingOnWatchLocked(id string) bool {
	l := h.compacting[id]
	if l == nil {
		return false
	}
	_, live := h.wakeLines[l]
	return live && h.participantNotes[id].RefreshLent.Mode == aiwire.RefreshCompact
}

// refreshingOnWatchLocked は、参加者 id が watch 側のリフレッシュの準備中か、会話のクリアで新しい会話に替わる（または同じ会話が空になる）のを待っているか、
// 会話のコンパクトが済むのを待っているか（h.mu を持って呼ぶ）
func (h *Hub) refreshingOnWatchLocked(id string) bool {
	n := h.participantNotes[id]
	if h.refreshReady[id] && n.RefreshDue.Mode != "" || h.compactingOnWatchLocked(id) {
		return true
	}
	return h.clearing[id] != nil && n.RefreshLent.Mode == aiwire.RefreshClear && n.RefreshLent.Session != "" && n.RefreshLent.Session == n.SessionID
}

// MarkRefreshReady は、セッション session のターンが正常終了し、watch 側のリフレッシュを実行してよいと覚える。
// その時点で通り道が一時切断中でも準備印を立てておき、再接続時に（次のターンが始まる前なら）拾わせる
func (h *Hub) MarkRefreshReady(session string) {
	id := h.joinedOfSession(session)
	if id == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n := h.participantNotes[id]
	if n.RefreshDue.Mode == "" {
		if c := h.clearingInPlaceLocked(id); c != nil {
			c.ended = true
		}
		return
	}
	h.readyRefreshLocked(id)
}

// readyRefreshLocked は、参加者 id のリフレッシュリクエストを流してよいと覚え、受けられる通り道に知らせる（h.mu を持って呼ぶ）
func (h *Hub) readyRefreshLocked(id string) {
	n := h.participantNotes[id]
	if h.refreshReady == nil {
		h.refreshReady = map[string]bool{}
	}
	h.refreshReady[id] = true
	for l := range h.wakeLines {
		if slices.Contains(l.limits.Refresh, n.RefreshDue.Mode) && h.lendsTo(l, n) && !h.wakeAbsent[id][l.id] {
			select {
			case l.ready <- struct{}{}:
			default:
			}
		}
	}
}

// ClearRefreshReady は、セッション session で新しいターンが始まったときに、未実行の watch リフレッシュ準備印を下ろす（ターン途中の切り替えを防ぐ）
func (h *Hub) ClearRefreshReady(session string) {
	id := h.joinedOfSession(session)
	if id == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if c := h.clearing[id]; c != nil {
		c.ended = false
	}
	if h.refreshReady[id] {
		delete(h.refreshReady, id)
		h.signalWakes(id)
	}
}

// nextWatchRefresh は、通り道 l へ流す準備済みのリフレッシュリクエストを 1 件選び、RefreshDue → RefreshLent へ原子的に移して返す（無ければ false）
func (h *Hub) nextWatchRefresh(l *wakeLine) (aiwire.WatchRefresh, bool) {
	if len(l.limits.Refresh) == 0 {
		return aiwire.WatchRefresh{}, false
	}
	joined := h.joinedParticipants()
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.wakeLines[l]; !ok {
		return aiwire.WatchRefresh{}, false
	}
	ids := make([]string, 0, len(h.refreshReady))
	for id := range h.refreshReady {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		if !joined[id] {
			delete(h.refreshReady, id)
			continue
		}
		n := h.participantNotes[id]
		if !n.ready() || n.Ended || n.SessionID == "" || n.RefreshDue.Mode == "" {
			delete(h.refreshReady, id)
			continue
		}
		if !slices.Contains(l.limits.Refresh, n.RefreshDue.Mode) || !h.lendsTo(l, n) || h.wakeAbsent[id][l.id] {
			continue
		}
		due, err := h.lendRefreshLocked(id, n.SessionID, l.limits.ClearIn)
		if err != nil {
			fmt.Fprintf(os.Stderr, "%s could not take watch refresh of %s: %v\n", stamp(), id, err)
			return aiwire.WatchRefresh{}, false
		}
		if due.Mode == aiwire.RefreshClear {
			h.waitForClearLocked(id, l)
		} else {
			if h.compacting == nil {
				h.compacting = map[string]*wakeLine{}
			}
			h.compacting[id] = l
		}
		return aiwire.WatchRefresh{
			Session: n.SessionID,
			Mode:    due.Mode,
			Text:    due.Text,
			Title:   h.participantTitlesHeld(id).Session,
		}, true
	}
	return aiwire.WatchRefresh{}, false
}

// rollbackWatchRefresh は、SSE 書き込み失敗時に RefreshLent を RefreshDue へ戻し、次の再接続で拾い直せるようにする
func (h *Hub) rollbackWatchRefresh(session, mode, text string) {
	if session == "" || mode == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, n := range h.participantNotes {
		if n.RefreshLent.Session != session || n.RefreshLent.Mode != mode || n.RefreshLent.Text != text || n.RefreshDue.Mode != "" {
			continue
		}
		h.dueAgainLocked(id)
		if h.refreshReady == nil {
			h.refreshReady = map[string]bool{}
		}
		h.refreshReady[id] = true
		if err := h.putParticipantNotes(); err != nil {
			fmt.Fprintf(os.Stderr, "%s could not rollback watch refresh of %s: %v\n", stamp(), id, err)
		}
		return
	}
}

// dueAgainLocked は、参加者 id の渡したリフレッシュリクエスト（RefreshLent）を、渡す前（RefreshDue）に戻す。
// 渡したあとに新しい頼みが来ていれば、そちらを残す（h.mu を持って呼ぶ。置き場所には呼んだ側が書く）
func (h *Hub) dueAgainLocked(id string) {
	n := h.participantNotes[id]
	if n.RefreshDue.Mode == "" {
		n.RefreshDue = refreshDue{Mode: n.RefreshLent.Mode, Text: n.RefreshLent.Text}
	}
	n.RefreshLent = refreshLent{}
	h.participantNotes[id] = n
}

// tellRefreshFailedLocked は、参加者 id の会話に、watch 側のリフレッシュがうまくいかなかった知らせ text を積む（h.mu を持って呼ぶ）
func (h *Hub) tellRefreshFailedLocked(id, text string) {
	h.enqueueWake(wakeItem{participant: id, kind: wakeRefreshFailed, line: text})
	h.signalWakes(id)
}

// AckWatchRefresh は、watch 側のリフレッシュがうまくいかなかった報告（result）を受け、RefreshLent を消して元の会話へその知らせを 1 度だけ積む。
// 同じ会話のまま空になったと先に見た会話のクリア（clearedInPlace）の失敗も、同じに伝える。
// ほかの文が先に来たのでやめた（RefreshOvertaken）なら、伝えずに頼みを戻し、そのターンの終わり（もう終わっていれば、すぐ）にもう一度渡す
func (h *Hub) AckWatchRefresh(session, mode, result string) error {
	if session == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, n := range h.participantNotes {
		if n.RefreshLent.Session != session || (mode != "" && n.RefreshLent.Mode != mode) {
			continue
		}
		if result == aiwire.RefreshOvertaken {
			c := h.clearingInPlaceLocked(id)
			h.dueAgainLocked(id)
			if c != nil && c.ended {
				h.readyRefreshLocked(id)
			}
			h.signalWakes(id)
			return h.putParticipantNotes()
		}
		text := watchRefreshFailedText
		if n.RefreshLent.Mode == aiwire.RefreshCompact {
			text = watchCompactFailedText
			if result == aiwire.RefreshShortened {
				text = watchCompactShortenedText
			}
		}
		n.RefreshLent = refreshLent{}
		h.participantNotes[id] = n
		if err := h.putParticipantNotes(); err != nil {
			// 部品はもう一度は報告しないので、知らせは送る（記録は次に書くときに追いつく）
			fmt.Fprintf(os.Stderr, "%s the failed refresh of %s is not kept: %v\n", stamp(), id, err)
		}
		h.tellRefreshFailedLocked(id, text)
		return nil
	}
	if mode != aiwire.RefreshClear || result == aiwire.RefreshOvertaken {
		return nil
	}
	for id, cleared := range h.clearedInPlace {
		if cleared == session && h.participantNotes[id].SessionID == session {
			delete(h.clearedInPlace, id)
			h.tellRefreshFailedLocked(id, watchRefreshFailedText)
			return nil
		}
	}
	return nil
}

// aiRefreshReady は、ターンの終わりのフックが「watch 側のリフレッシュを実行してよい」と常駐に伝える口（{"sessionId"}）
func (o Options) aiRefreshReady(w http.ResponseWriter, r *http.Request) {
	var req aiwire.SessionRequest
	if !readJSON(w, r, &req) {
		return
	}
	o.Hub.MarkRefreshReady(req.SessionID)
	writeJSON(w, struct{}{})
}

// TurnEndDue は、会話のセッション session に結んだ参加者が、ターンを終える前にする事（AI に渡す英語の文。無ければ空）。
// リフレッシュリクエストのやり方を名乗った参加者には: 部品に渡したのに済まなかった頼みがあれば、それを伝える文（やり方ごと。1 度だけ。渡したら消す）。
// 頼みをまだ部品が受け取っていなければ空（このターンの終わりに部品が受け取る）。watch 側が会話のコンパクトをしている間も空（済んだ事と失敗は watch 側が知らせる）。会話のクリアを名乗った参加者には、ワークルームの引継ぎ対象チケットの事とノートを書いて会話のクリアを頼む文
// （エンジンの HandoffDue。作業が替わった常駐メッセージのあとに先に渡していても、AI が頼みを出すまで毎ターン）があれば、それ。
// どの参加者にも、ほかにする事が無ければ、作業中で利用者を待っていないときに作業ごとに 1 度、今の作業を続けるよう促す文（goOnNudgeLocked。済まなかった知らせにも、改行して続ける）
func (h *Hub) TurnEndDue(session string) (string, error) {
	id := h.joinedOfSession(session)
	if id == "" {
		return "", nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n := h.participantNotes[id]
	modes := h.refreshModesLocked(id)
	failed := ""
	if n.RefreshDue.Mode != "" && len(modes) > 0 || h.compactingOnWatchLocked(id) {
		return "", nil
	}
	if c := h.clearingInPlaceLocked(id); c != nil && !c.waited {
		c.waited = true // ほかの文が先に来たのでやめた、という報告が、そのターンの終わりより遅れて来ることがある
		return "", nil
	}
	if n.RefreshLent.lent() {
		failed = refreshFailedText
		if n.RefreshLent.Mode == aiwire.RefreshCompact {
			failed = compactFailedText
		}
		was := n
		n.RefreshLent = refreshLent{}
		h.participantNotes[id] = n
		if err := h.putParticipantNotes(); err != nil {
			h.participantNotes[id] = was // 伝えていないので、次のターンの終わりに伝える
			return "", err
		}
		h.signalWakes(id)
	} else if room := h.actorOfParticipantHeld(id).Workroom; room != "" && slices.Contains(modes, aiwire.RefreshClear) && h.deniedLocked(id) == nil {
		due, _, err := h.readHandoffHeld(room)
		if err != nil {
			return "", nil // 会話を空にするはずの AI に続けるよう言うかもしれないので、続行催促もしない（どれも次のターンの終わりに）
		}
		if due.Text != "" {
			return pluginHostLine(due.Plugin, due.Text), nil
		}
	}
	return strings.TrimSpace(failed + "\n" + h.goOnNudgeLocked(id)), nil
}

// handoffAheadHeld は、参加者 id に、前の作業の事とノートを書いて会話のクリアを頼む文を今渡すなら、その頼み（h.mu を持って呼ぶ）。
// 会話のクリアを名乗った参加者で、リフレッシュリクエストを受けていない（部品に渡していない・済んでいない）間の、ワークルームの引継ぎ対象チケットへの頼み
func (h *Hub) handoffAheadHeld(id string) (engine.Handoff, bool) {
	if !slices.Contains(h.refreshModesLocked(id), aiwire.RefreshClear) {
		return engine.Handoff{}, false
	}
	due, ok, err := h.handoffDueHeld(id)
	return due, ok && err == nil
}

// handoffDueHeld は、参加者 id が会話のクリアをできるなら渡す頼み（リフレッシュリクエストを受けていない間の、ワークルームの引継ぎ対象チケットへの頼み。h.mu を持って呼ぶ）。
// 頼みが有るかを読めなければ err（無いとは限らない）
func (h *Hub) handoffDueHeld(id string) (engine.Handoff, bool, error) {
	n := h.participantNotes[id]
	if n.RefreshDue.Mode != "" || n.RefreshLent.lent() {
		return engine.Handoff{}, false, nil
	}
	room := h.actorOfParticipantHeld(id).Workroom
	if room == "" {
		return engine.Handoff{}, false, nil
	}
	due, ok, err := h.readHandoffHeld(room)
	if err != nil {
		if h.handoffUnread == nil {
			h.handoffUnread = map[string]bool{}
		}
		h.handoffUnread[id] = true
		return engine.Handoff{}, false, err
	}
	delete(h.handoffUnread, id)
	return due, ok, nil
}

// readHandoffHeld は、ワークルーム room の会話を空にする頼みを読む（休みの間は読まずに err。h.mu を持って呼ぶ）
func (h *Hub) readHandoffHeld(room string) (due engine.Handoff, ok bool, err error) {
	err = h.unlessResting(restWork, func() (err error) {
		due, ok, err = h.engine.HandoffDue(room, hubSource{h})
		return err
	})
	return due, ok, err
}

// handoffGone は、キューの会話を空にする頼み it が、もう要らないか（空にする頼みを受けた・前の作業が替わった・無くなった・自動判定の断りで止まった。h.mu を持って呼ぶ）。
// 要らない頼みを渡すと、空にしたあとの会話がもう一度空にしてしまう。断りで止まった会話は利用者が見るまで空にさせず、また動いたらターンの終わりに頼み直す（TurnEndDue）
func (h *Hub) handoffGone(it wakeItem) bool {
	if !slices.Contains(h.refreshModesLocked(it.participant), aiwire.RefreshClear) && !h.clearUntoldLocked(it.participant) {
		return true
	}
	due, ok, err := h.handoffDueHeld(it.participant)
	if err != nil {
		return h.deniedLocked(it.participant) != nil // 要らなくなったとは言えないので残す（渡しもしない。handoffWaits）
	}
	return !ok || due.Target != it.handoff || h.deniedLocked(it.participant) != nil
}

// handoffWaits は、キューの会話を空にする頼み it が、今は会話を空にできないので、できると伝えられるまで待つか（clearUntoldLocked）か、頼みがまだ要るかを読めるまで待つか（この問いの前に handoffGone で訊く。後ろの知らせは待たせない。h.mu を持って呼ぶ）
func (h *Hub) handoffWaits(it wakeItem) bool {
	return it.kind == wakeHandoff && (h.handoffUnread[it.participant] || !slices.Contains(h.refreshModesLocked(it.participant), aiwire.RefreshClear))
}

// askHandoffAheadHeld は、このバルクで常駐メッセージを受けた参加者に、前の作業の事とノートを書いて会話を空にする頼みを先に渡す（同じ前の作業には 1 度。h.mu を持って呼ぶ）。
// ターンの終わりのフックが止めて頼む（AI のプログラムが黄色の差し止めを出す）前に、作業が替わった常駐メッセージのすぐ後ろで頼む。
// 行った参加者 self（常駐メッセージは結果の notice で受ける）には notice に足して返し、ほかの参加者にはキューに積む
func (h *Hub) askHandoffAheadHeld(envelopes []hostEnvelope, messages []engine.HostMessage, actor *engine.Actor, self, notice string) string {
	ask := func(id string) (string, bool) {
		due, ok := h.handoffAheadHeld(id)
		n := h.participantNotes[id]
		if !ok || h.deniedLocked(id) != nil || (n.HandoffAsked != nil && *n.HandoffAsked == due.Target) {
			return "", false
		}
		was := n
		n.HandoffAsked = &due.Target
		h.participantNotes[id] = n
		if err := h.putParticipantNotes(); err != nil {
			h.participantNotes[id] = was
			fmt.Fprintf(os.Stderr, "%s the handoff asked of %s is not kept: %v\n", stamp(), id, err)
			return "", false
		}
		return pluginHostLine(due.Plugin, due.Text), true
	}
	asked := map[string]bool{}
	for _, e := range envelopes {
		if asked[e.participant] {
			continue
		}
		asked[e.participant] = true
		if line, ok := ask(e.participant); ok {
			h.enqueueWake(wakeItem{participant: e.participant, kind: wakeHandoff, line: line, handoff: *h.participantNotes[e.participant].HandoffAsked})
		}
	}
	if self == "" || actor == nil || actor.Kind != "ai" {
		return notice
	}
	for _, m := range messages {
		if m.Workroom != actor.Workroom {
			continue
		}
		if line, ok := ask(self); ok {
			return addNoticeLine(notice, line)
		}
		break
	}
	return notice
}

// aiHandoffDue は、ターンの終わりのフックが訊く、そのセッションの AI がターンを終える前にする事（{"text"}。無ければ空。TurnEndDue）
func (o Options) aiHandoffDue(w http.ResponseWriter, r *http.Request) {
	var req aiwire.SessionRequest
	if !readJSON(w, r, &req) {
		return
	}
	text, err := o.Hub.TurnEndDue(req.SessionID)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, aiwire.HookText{Text: text})
}
