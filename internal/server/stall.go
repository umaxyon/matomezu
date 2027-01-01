package server

// 停滞: 生きている参加者のワークルームが作業中のまま、最後に呼ばれてから決まった長さが過ぎ、利用者を待っていない様子（決めるのは base の stall.ts）。
// 常駐は StallCheckEvery ごとに確かめ、様子を窓に知らせ（participantLive の Stalled）、停滞した AI に 1 度だけ知らせる。
// 知らせた覚えは、その AI がツールを使って動いたら消す（ターンが始まっただけでは消さない。知らせで起きて待つだけの AI に送り直さない）。
// 停滞を決めるのに要る、常駐だけが知る様子（利用者トリガートークのときの作業・最後にターンが始まった時刻・利用者にツールの許可を求めているか）の入れ物（stallNote）もここで持つ（許可の印の上げ下げは permission_ask.go）。
// 待ち催促（作業中の AI が利用者を待ったまま決まった長さ動かなければ、利用者に郵便を 1 通足す。AI待機対象 1 つに 1 度の覚えはワークルームのレコードにあるので、起動し直しても重ねない）もここで確かめる。
// ターンの終わりのマージ催促（同じ判定で、作業中で利用者を待っていない AI のブランチにだけあるコミットがあれば 1 度催促する）と、催促した覚えもここで持つ。どれも常駐だけが持つ記録で、起動し直すと消える

import (
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// StallCheckEvery は、停滞を確かめる間隔（決めた長さを過ぎてから鳥が眠り知らせが届くまでの遅れになるので、短く）
const StallCheckEvery = 30 * time.Second

// stallNote は、参加者 1 人の停滞の様子と、決めるのに要る常駐だけが知る様子
type stallNote struct {
	stalled       bool            // 停滞している（窓に知らせた様子）
	noticed       bool            // 停滞を AI に知らせ、そのあと AI がまだツールを使っていない
	talkUnread    bool            // 最後の利用者トリガートークのときの作業を、まだ読めていないか
	talkedOn      *engine.WorkKey // 最後の利用者トリガートークのときの作業のレコード（作業中でなければ nil）
	turnStartedAt string          // 最後にターンが始まった時刻（RFC 3339。無ければ空）
	inTurn        bool            // ターンの途中か（ターンが始まるかツールを使い終えてから、ターンが終わった知らせが来ていない。inTurnLocked）
	// askingTools は、AI のプログラムが使用の許可を利用者に求めていて、まだ使い終えていないツールの鍵（フックの tool。許可を求めたフックで足し、
	// 利用者がその問いに答えた知らせかそのツールを使い終えたフックで外し、問いに答えた知らせ（どの問いか分からない物）・ターンが終わった・始まったときに全部外す。
	// permissionAskedLocked・permissionAnsweredLocked）。1 つでもあれば利用者を待っている（窓に askingPermission と知らせ、鳥に許可待ちの印を出す）。
	// ツールごとに持つのは、並んで動くサブエージェントのほかのツールが終わっても、許可を待つツールの印を下ろさないため。
	// 問いに答えた事を伝えない部品では、許されてもツールが失敗したとき（使い終えたフックが来ない）は、ターンが終わるまで残る。
	// ほかの覚えと同じく起動し直すと消えるので、許可を待つ間に常駐を起動し直すと、利用者が答えるまでに停滞になることがある
	// 値は、その問いに利用者が窓で答えるのを待っているフック（端末だけで答えられる問いなら空。permission_ask.go）
	askingTools map[string][]*permissionWait
	// denials は、自動の判定が断った、覚えているツールの使用（古い順）。stoppedOn は、そのうち AI が断られて止まった物（止まっていなければ nil。tool_denial.go）
	denials   []*toolDenial
	stoppedOn *toolDenial
	// mergeNudged は、マージを催促した作業のレコードとブランチの先頭のコミット（同じ物には催促し直さない。作業が替わるか先頭が進めば、また催促する）
	mergeNudged mergeNudge
	// goOnNudged は、今の作業を続けるよう促した作業のレコード（同じ作業には促し直さない。作業が替わって戻っても）。
	// 変えるときは写してから足す
	goOnNudged map[engine.WorkKey]bool
}

// mergeNudge は、マージを催促した先: 作業のレコードとブランチの先頭のコミット
type mergeNudge struct {
	work engine.WorkKey
	head string
}

// mergeOf は、マージ催促の知らせが言う作業とブランチ（役目を終えたかを見直すのに使う。spent_notices.go）
type mergeOf struct {
	Work   engine.WorkKey     `json:"work"`
	Branch engine.BranchFacts `json:"branch"`
}

// CheckStalls は、時点 now の参加者それぞれの停滞を確かめ、変わった様子を窓に知らせ、停滞した AI にまだ知らせていなければ知らせる。
// 続けて待ち催促で行う物を、利用者として行う（行うのは h.mu を外してから。断られたり失敗したりしても、ほかの物は行う）
func (h *Hub) CheckStalls(now time.Time) error {
	performs, err := h.checkStallsLocked(now)
	if err != nil {
		return err
	}
	var errs []error
	for _, p := range performs {
		var on *engine.On
		if p.Record != "" {
			on = &engine.On{Record: p.Record}
		}
		done, err := h.Perform(performOne(p.Action, p.Args, on))
		if err != nil {
			errs = append(errs, err)
		} else if !done.OK {
			errs = append(errs, fmt.Errorf("%s was refused: %s %s", p.Action, done.Reason, done.Detail))
		}
	}
	return errors.Join(errs...)
}

// checkStallsLocked は、CheckStalls の h.mu を持つ所: 停滞を確かめて知らせ、待ち催促で行う物を集めて返す
func (h *Hub) checkStallsLocked(now time.Time) ([]engine.HostPerform, error) {
	records, err := h.records()
	if err != nil {
		return nil, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	rooms := []engine.WaitNudgeRoom{}
	occupant := h.occupants(records)
	seen := map[string]bool{}
	// 時間切れになったら、残りの参加者の印は変えない（ワークルームにいない参加者の覚えは、下で捨てる）
	resting, stopped := h.resting(restStalls, now)
	failed := false
	for room, p := range occupant {
		seen[p] = true
		if stopped {
			continue
		}
		alive, err := h.aliveLocked(p, now)
		if err != nil {
			fmt.Fprintf(os.Stderr, "%s could not tell whether %s is alive: %v\n", stamp(), p, err)
			continue
		}
		if h.handoffUnread[p] {
			h.signalWakes(p) // 読めずに待たせた、会話を空にする頼みを、読めるようになったら流す
		}
		facts := h.stallFactsLocked(p, alive)
		st := h.stalls[p]
		stalled, told, notice, plugin, err := h.engine.WorkroomStall(room, facts, now, resting, hubSource{h})
		if err != nil {
			// この参加者の印は変えず、時間切れでなければ、ほかの参加者を続ける
			fmt.Fprintf(os.Stderr, "%s could not tell whether %s is stalled: %v\n", stamp(), p, err)
			failed, stopped = true, h.restStopped(restStalls, err, now)
			continue
		}
		rooms = append(rooms, engine.WaitNudgeRoom{Workroom: room, Facts: facts})
		changed := stalled != st.stalled
		st.stalled = stalled
		// 知らせないとき（told が false）は、停滞の印だけを出し、AI には知らせない（続行催促が止められている）
		if stalled && !st.noticed && told {
			st.noticed = true
			h.replaceNudgeLocked(wakeItem{participant: p, kind: wakeStall, line: pluginHostLine(plugin, notice), event: "stall"})
		}
		h.setStallLocked(p, st)
		if changed {
			h.announceLive(p)
		}
	}
	// ワークルームにいない参加者の覚えは捨てる
	h.pruneWorktreesLocked(occupant)
	for p := range h.stalls {
		if !seen[p] {
			waits := waitsOf(h.stalls[p].askingTools)
			endWaitsLocked(waits)
			denied := h.stalls[p].stoppedOn != nil
			delete(h.stalls, p)
			if denied {
				h.toolDenialsChangedLocked()
			}
			if len(waits) > 0 {
				h.permissionAsksChangedLocked()
			}
		}
	}
	if stopped {
		return nil, nil
	}
	if !failed {
		h.restEnded(restStalls, now)
	}
	if _, resting := h.resting(restWaitNudges, now); resting {
		return nil, nil
	}
	performs, err := h.engine.WaitNudges(rooms, now, hubSource{h})
	if err == nil {
		h.restEnded(restWaitNudges, now)
	} else {
		h.restStopped(restWaitNudges, err, now)
	}
	return performs, err
}

// HeardTurnBranch は、セッション sessionID のフックがターンの終わりに読んだブランチ b を受け、結ばれた参加者にマージを催促する（mergeNudgeLocked）
func (h *Hub) HeardTurnBranch(sessionID string, p aiProgram, b aiwire.TurnBranch) error {
	var err error
	herr := h.heardHook(sessionID, p, func(_ []participantRecord, ids []string) bool {
		for _, id := range ids {
			h.mergeNudgeLocked(id, b)
		}
		return false
	})
	if herr != nil {
		return herr
	}
	return err
}

// mergeNudgeLocked は、ターンを終えた参加者 p のワークルームが作業中で、p が利用者を待っておらず、ブランチ b にほかのブランチにもリモートにも無いコミットがあれば、
// マージを催促する（同じ作業と先頭のコミットの組には続けて催促しない。h.mu を持って呼ぶ）。催促したら停滞の知らせを重ねない（停滞を知らせた覚えを立て、AI がツールを使えば消える）
func (h *Hub) mergeNudgeLocked(p string, b aiwire.TurnBranch) {
	room := h.actorOfParticipantHeld(p).Workroom
	if room == "" {
		return
	}
	if b.Only <= 0 || b.Head != h.stalls[p].mergeNudged.head {
		h.dropMergeNudgeLocked(p) // 取り込まれたか先頭が進んだので、前の先頭への催促は合わない
	}
	if b.Only <= 0 || b.Head == "" {
		return
	}
	facts := h.stallFactsLocked(p, true)
	st := h.stalls[p]
	// その作業にまだ今の作業を続けるよう促していないなら、マージを催促しない（ターンの終わりの問いで促す文が取り込みの事も言う。そのターンに促せなければ、催促は促したあとのターンに遅れる）
	goOn, _, _, started, err := h.readGoOnNudgeLocked(room, facts)
	if err != nil {
		return // 次のターンの終わりに
	}
	if goOn && started != nil && !st.goOnNudged[*started] {
		return
	}
	var nudge bool
	var notice, plugin string
	var work *engine.WorkKey
	if h.unlessResting(restWork, func() (err error) {
		nudge, notice, plugin, work, err = h.engine.WorkroomMergeNudge(room, facts, engine.BranchFacts{Branch: b.Branch, Only: b.Only}, hubSource{h})
		return err
	}) != nil || !nudge || work == nil {
		return
	}
	to := mergeNudge{work: *work, head: b.Head}
	if st.mergeNudged == to {
		return
	}
	st.mergeNudged = to
	st.noticed = true
	h.setStallLocked(p, st)
	h.replaceNudgeLocked(wakeItem{participant: p, kind: wakeMerge, line: pluginHostLine(plugin, notice), mergeOf: &mergeOf{Work: *work, Branch: engine.BranchFacts{Branch: b.Branch, Only: b.Only}}})
}

// goOnNudgeLocked は、ターンを終えようとする参加者 p のワークルームが作業中で、p が利用者を待っていなければ、今の作業を続けるよう促す文（AI に渡す 1 行。無ければ空）。
// 作業ごとに 1 度だけ促し（促すまでは、その作業にマージを催促しない。mergeNudgeLocked）、促したら停滞の知らせを重ねない（停滞を知らせた覚えを立て、AI がツールを使えば消える）。h.mu を持って呼ぶ
func (h *Hub) goOnNudgeLocked(p string) string {
	room := h.actorOfParticipantHeld(p).Workroom
	if room == "" {
		return ""
	}
	nudge, notice, plugin, work, err := h.readGoOnNudgeLocked(room, h.stallFactsLocked(p, true))
	if err != nil || !nudge || work == nil {
		return ""
	}
	st := h.stalls[p]
	if st.goOnNudged[*work] {
		return ""
	}
	nudged := map[engine.WorkKey]bool{*work: true}
	for k := range st.goOnNudged {
		nudged[k] = true
	}
	st.goOnNudged = nudged
	st.noticed = true
	h.setStallLocked(p, st)
	return pluginHostLine(plugin, notice) + h.noticeSuffixHeld("stall", "", p)
}

// readGoOnNudgeLocked は、ワークルーム room の続行催促を読む（休みの間は読まずに err。h.mu を持って呼ぶ）
func (h *Hub) readGoOnNudgeLocked(room string, facts engine.StallFacts) (nudge bool, notice, plugin string, work *engine.WorkKey, err error) {
	err = h.unlessResting(restWork, func() (err error) {
		nudge, notice, plugin, work, err = h.engine.WorkroomGoOnNudge(room, facts, hubSource{h})
		return err
	})
	return nudge, notice, plugin, work, err
}

// stallFactsLocked は、参加者 p の、常駐だけが知る様子（alive は生きているか。h.mu を持って呼ぶ）
func (h *Hub) stallFactsLocked(p string, alive bool) engine.StallFacts {
	if h.stalls[p].talkUnread {
		h.readTalkedOnLocked(p, h.actorOfParticipantHeld(p).Workroom)
	}
	st := h.stalls[p]
	denied := ""
	if d := h.deniedLocked(p); d != nil {
		denied = d.id
	}
	return engine.StallFacts{ToolDenialID: denied, CalledAt: h.participantNotes[p].Called, Alive: alive, AskingPermission: len(st.askingTools) > 0, TalkedOn: st.talkedOn, TurnStartedAt: st.turnStartedAt}
}

// setStallLocked は、参加者 p の停滞の様子を st にし、停滞が解けたなら、まだ渡していない停滞の知らせを捨てる（h.mu を持って呼ぶ）
func (h *Hub) setStallLocked(p string, st stallNote) {
	if h.stalls == nil {
		h.stalls = map[string]stallNote{}
	}
	was := h.stalls[p].stalled
	h.stalls[p] = st
	if was && !st.stalled {
		h.dropSpentNoticesLocked(p)
	}
}

// stallMovedLocked は、参加者 p が呼ばれた（動いた）ので、停滞を解いて窓に知らせる。usedTool は、AI がツールを使ったか（停滞を知らせた覚えも消す）（h.mu を持って呼ぶ）
func (h *Hub) stallMovedLocked(p string, usedTool bool) {
	st, ok := h.stalls[p]
	if !ok {
		return
	}
	was := st.stalled
	st.stalled = false
	if usedTool {
		st.noticed = false
	}
	h.setStallLocked(p, st)
	if was {
		h.announceLive(p)
	}
}

// turnStartedLocked は、参加者 p のターンが時点 now に始まったことを覚える（h.mu を持って呼ぶ）
func (h *Hub) turnStartedLocked(p string, now time.Time) {
	stalled, asking := h.stalledLocked(p), h.askingPermissionLocked(p)
	st := h.stalls[p]
	st.turnStartedAt = now.UTC().Format(time.RFC3339Nano)
	ended := waitsOf(st.askingTools)
	endWaitsLocked(ended)
	st.askingTools = nil
	st.stalled = false
	h.setStallLocked(p, st)
	h.askingMovedLocked(p, stalled, asking)
	if len(ended) > 0 {
		h.permissionAsksChangedLocked()
	}
	h.inTurnLocked(p, true)
}

// inTurnLocked は、参加者 p がターンの途中か in を覚え、窓に見せる様子（workingUnreachedLocked）が変われば知らせる（h.mu を持って呼ぶ）
func (h *Hub) inTurnLocked(p string, in bool) {
	st := h.stalls[p]
	if st.inTurn == in {
		return
	}
	st.inTurn = in
	h.setStallLocked(p, st)
	if h.wakeStateLocked(p, time.Now()) == engine.WakeLost {
		h.announceLive(p)
	}
}

// workingUnreachedLocked は、起こす知らせの通り道の様子が wake の参加者 p が、通り道が切れたままターンの途中か（フックの知らせは通り道と別に届く。h.mu を持って呼ぶ）
func (h *Hub) workingUnreachedLocked(p, wake string) bool {
	return wake == engine.WakeLost && h.stalls[p].inTurn
}

// askingMovedLocked は、参加者 p の停滞（前は stalled）か、許可を求めている様子（前は asking）が変わっていれば、窓に 1 度だけ知らせる（h.mu を持って呼ぶ）
func (h *Hub) askingMovedLocked(p string, stalled, asking bool) {
	if h.stalledLocked(p) != stalled || h.askingPermissionLocked(p) != asking {
		h.announceLive(p)
	}
}

// userTalkedOnLocked は、ワークルーム room の参加者 p に利用者トリガートークがあったので、そのときの作業のレコードを覚え、自動判定の断りを忘れる（h.mu を持って呼ぶ）
func (h *Hub) userTalkedOnLocked(p, room string) {
	h.forgetDenialsLocked(p)
	h.readTalkedOnLocked(p, room)
}

// readTalkedOnLocked は、利用者トリガートークのあったワークルーム room の作業を読んで覚える。読めなければ、読んでいない事を覚え、
// 様子を使うとき（stallFactsLocked）に読み直す（忘れると、利用者が話した作業なのに続行を催促する。h.mu を持って呼ぶ）
func (h *Hub) readTalkedOnLocked(p, room string) {
	var key *engine.WorkKey
	err := h.unlessResting(restWork, func() (err error) {
		key, err = h.engine.WorkroomWorkKey(room, hubSource{h})
		return err
	})
	st := h.stalls[p]
	if st.talkUnread = err != nil; err == nil {
		st.talkedOn = key
	}
	h.setStallLocked(p, st)
}

// stalledLocked は、参加者 p が停滞しているか（窓に知らせた様子。h.mu を持って呼ぶ）
func (h *Hub) stalledLocked(p string) bool {
	return h.stalls[p].stalled
}
