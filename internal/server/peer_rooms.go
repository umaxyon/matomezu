package server

// ほかのホストとのワークルームの一覧: 常駐どうしが、自分の一覧（参加の確定した AI のいるワークルームの名前と、作業中・空き）の変わった所だけを送り合い、
// 相手の一覧の写しを常駐だけが持つ（起動し直すと消え、つながったときに取り直す）。AI の指示は挟まず、間を置いて送り続けない。
// 自分の一覧は、レコードか参加者の様子が変わったら（kickRooms）少し待ってまとめて作り直し、変わっていれば番号を 1 つ上げ、つながっているペアリングしたホストに差分を送る。
// 届かない差分は捨てる（次につながったときの取り直しで埋まる）。受けた側は、手元の起動の印と番号が差分の「前」と合えば当て、合わなければ取り直す。
// 取り直すのは、相手とつながったと分かったとき（相手の hello の口に通った・相手がこちらの hello の口に来た）と、届いた差分が当たらなかったとき・当てたら写しの行が上限を超えたときだけ。
// 写しは、list_workrooms と、画面のほかのホストの行が使う（相手に聞かずに答える）。つながっていない相手の写しは出さない。
// 自分の一覧と写しの行は、様子が変わった（足された・作業中と空きが入れ替わった）順の通し番号を持つ（このホストの中だけの物で、相手には送らない）。
// AI 用ホストリストは、この番号の新しい順に並べる
//
//	POST /peer/v1/workrooms 差分 {"epoch", "from", "to", "changes": [{"name", "activity"} か {"name", "removed": true}]}  204
//	GET  /peer/v1/workrooms?epoch=&since=  {"epoch", "version", "full", "rows"（full のとき）, "changes"（full でないとき）}
//	  手元の印が今の起動の物で、since からの変わりを覚えていれば（直近 roomHistoryMax 回分）差分、ほかは全部

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/peer"
)

const (
	roomHistoryMax = 100                    // 差分で答えるために覚える、近い変わりの数
	roomRowsMax    = 500                    // 受ける一覧と、その写しの行の上限
	roomsSettle    = 200 * time.Millisecond // 続いた変わりを 1 回にまとめて待つ間
)

// RoomRow は、ワークルームの一覧の 1 行: 名前と作業の様子（working・idle・unknown）と、そこにいる AI が生きているか（alive・lapsed・unknown）と、
// AI の UI（このホストの行で、分かるときだけ。ほかのホストの写しは持たない）
type RoomRow struct {
	Name     string `json:"name"`
	Activity string `json:"activity"`
	Alive    string `json:"alive"`
	AiUi     string `json:"aiUi,omitempty"`
}

// 一覧の行の、そこにいる AI が生きているか
const (
	roomAlive   = "alive"   // 生きている
	roomLapsed  = "lapsed"  // 生きていない（参加はしている）
	roomUnknown = "unknown" // 分からない（古い版の相手の写し）
)

// aliveOf は、受けた生きているかの値（無い・知らない値は roomUnknown）
func aliveOf(v string) string {
	if v == roomAlive || v == roomLapsed {
		return v
	}
	return roomUnknown
}

// knownActivity は、写しの行の作業の様子の値（窓は、ほかの値の入った様子の知らせを読めない）
var knownActivity = map[string]bool{"working": true, "idle": true, "unknown": true}

// activityOf は、受けた作業の様子の値（無い・知らない値は unknown）
func activityOf(v string) string {
	if knownActivity[v] {
		return v
	}
	return "unknown"
}

// roomState は、一覧の 1 行の様子: 作業の様子と、そこにいる AI が生きているか
type roomState struct {
	activity string
	alive    string
}

// receivedState は、相手から受けた行の様子（activityOf・aliveOf）
func receivedState(activity, alive string) roomState {
	return roomState{activityOf(activity), aliveOf(alive)}
}

// roomChange は、差分の 1 行: 足す・変わる行は名前と様子、消える行は名前と removed
type roomChange struct {
	Name     string `json:"name"`
	Activity string `json:"activity,omitempty"`
	Alive    string `json:"alive,omitempty"`
	Removed  bool   `json:"removed,omitempty"`
}

// state は、差分の行の様子
func (c roomChange) state() roomState { return receivedState(c.Activity, c.Alive) }

// roomDiff は、一覧の番号 From から To への差分（Epoch は送り手の起動の印）
type roomDiff struct {
	Epoch   string       `json:"epoch"`
	From    int          `json:"from"`
	To      int          `json:"to"`
	Changes []roomChange `json:"changes"`
}

// roomsAnswer は、取り直しの答え
type roomsAnswer struct {
	Epoch   string       `json:"epoch"`
	Version int          `json:"version"`
	Full    bool         `json:"full"`
	Rows    []RoomRow    `json:"rows,omitempty"`
	Changes []roomChange `json:"changes,omitempty"`
}

// roomEntry は、一覧の 1 行の様子と、その様子になった順の通し番号（peerState.roomSeq から振る）
type roomEntry struct {
	state roomState
	seq   uint64
}

// roomCopy は、相手の一覧の写し
type roomCopy struct {
	epoch   string
	version int
	rows    map[string]roomEntry // 名前 → 様子
}

// localRooms は、自分の一覧（番号つき）と近い変わり
type localRooms struct {
	epoch   string
	version int
	rows    map[string]roomEntry
	history []roomDiff // 古い順。どれも From+1 == To で続いている
}

// noteRowsLocked は、一覧 was を、今の様子 now（名前 → 様子）にした物: 様子の同じ行は通し番号を保ち、足された・様子の変わった行に名前の順で新しい番号を振る（ps.mu を持って呼ぶ）
func (ps *peerState) noteRowsLocked(was map[string]roomEntry, now map[string]roomState) map[string]roomEntry {
	out := make(map[string]roomEntry, len(now))
	names := make([]string, 0, len(now))
	for name := range now {
		names = append(names, name)
	}
	slices.Sort(names)
	for _, name := range names {
		if old, ok := was[name]; ok && old.state == now[name] {
			out[name] = old
			continue
		}
		ps.roomSeq++
		out[name] = roomEntry{state: now[name], seq: ps.roomSeq}
	}
	return out
}

// applyChangesLocked は、差分の行 changes を一覧 rows に当てる（様子の変わった行に新しい番号。ps.mu を持って呼ぶ）
func (ps *peerState) applyChangesLocked(rows map[string]roomEntry, changes []roomChange) {
	for _, c := range changes {
		switch old, ok := rows[c.Name]; {
		case c.Removed:
			delete(rows, c.Name)
		case ok && old.state == c.state():
		default:
			ps.roomSeq++
			rows[c.Name] = roomEntry{state: c.state(), seq: ps.roomSeq}
		}
	}
}

// statesOf は、一覧の名前 → 様子
func statesOf(rows map[string]roomEntry) map[string]roomState {
	out := make(map[string]roomState, len(rows))
	for name, r := range rows {
		out[name] = r.state
	}
	return out
}

// --- 自分の一覧 ---

// kickRooms は、自分の一覧が変わったかもしれないと知らせる（待たない。h.mu を持っていてもよい）
func (h *Hub) kickRooms() {
	e := h.entrance.Load()
	if e == nil {
		return
	}
	select {
	case e.peers.roomsKick <- struct{}{}:
	default:
	}
}

// followRooms は、知らせを受けるたびに少し待ってから自分の一覧を作り直す（SetHostEntrance が立てる。入口を閉じたら止まる）
func (h *Hub) followRooms(e *hostEntrance) {
	for {
		select {
		case <-e.peers.roomsKick:
		case <-e.done:
			return
		}
		select {
		case <-time.After(roomsSettle):
		case <-e.done:
			return
		}
		select {
		case <-e.peers.roomsKick:
		default:
		}
		h.refreshRooms(e)
	}
}

// roomList は、時点 at の自分の一覧: 参加の確定した AI のいるワークルームの名前 → 様子と、そのうち AI の UI が分かる物の名前 → AI の UI と、
// 起こす知らせを渡せる通り道がつながっていない生きている AI のうち、いちばん早く参加の有効時間が過ぎる時点（無ければ零の時刻）
type roomList struct {
	states    map[string]roomState
	uis       map[string]string
	nextLapse time.Time
}

// roomsNow は、時点 at の自分の一覧
func (h *Hub) roomsNow(at time.Time) (roomList, error) {
	records, err := h.records()
	if err != nil {
		return roomList{}, err
	}
	rooms, err := h.workrooms()
	if err != nil {
		return roomList{}, err
	}
	settings, _ := h.Data()
	h.mu.Lock()
	defer h.mu.Unlock()
	occupant := h.occupants(records)
	var ids []string
	for _, r := range rooms {
		if occupant[r.ID] != "" {
			ids = append(ids, r.ID)
		}
	}
	activity, err := h.engine.WorkroomActivities(ids, hubSource{h})
	if err != nil {
		return roomList{}, err
	}
	aiUiOf := map[string]string{}
	for _, p := range records {
		if p.AiUi != "" {
			aiUiOf[p.ID] = p.AiUi
		}
	}
	out := roomList{states: map[string]roomState{}, uis: map[string]string{}}
	for _, r := range rooms {
		p := occupant[r.ID]
		if p == "" {
			continue
		}
		called, wake := h.participantNotes[p].Called, h.wakeStateLocked(p, at)
		alive, err := h.engine.ParticipantAlive(settings, called, wake, at)
		if err != nil {
			return roomList{}, err
		}
		st := roomState{activity[r.ID], roomLapsed}
		if alive {
			st.alive = roomAlive
			if wake == engine.WakeNone { // 時刻で生きているときだけ、切れ目を待つ
				lapses, ok, err := h.engine.ParticipantLapsesAt(settings, called)
				if err != nil {
					return roomList{}, err
				}
				if ok && (out.nextLapse.IsZero() || lapses.Before(out.nextLapse)) {
					out.nextLapse = lapses
				}
			}
		}
		out.states[r.Name] = st
		if ui := aiUiOf[p]; ui != "" {
			out.uis[r.Name] = ui
		}
	}
	return out, nil
}

// refreshRooms は、自分の一覧を作り直し、変わっていれば番号を上げて、つながっているペアリングしたホストに差分を送る（届かなければ捨てる）。
// いちばん早く参加の有効時間が過ぎる時点に、作り直しを予約し直す
func (h *Hub) refreshRooms(e *hostEntrance) {
	list, err := h.roomsNow(time.Now()) // ほかのホストへの写しは、名前と様子だけ（AI の UI は送らない）
	if err != nil {
		fmt.Fprintln(os.Stderr, "hosts: could not list the workrooms:", err)
		return
	}
	now := list.states
	ps := e.peers
	ps.mu.Lock()
	ps.scheduleLapseLocked(h, list.nextLapse)
	l := &ps.rooms
	changes := roomChanges(statesOf(l.rows), now)
	if len(changes) == 0 {
		ps.mu.Unlock()
		return
	}
	d := roomDiff{Epoch: l.epoch, From: l.version, To: l.version + 1, Changes: changes}
	l.version, l.rows = d.To, ps.noteRowsLocked(l.rows, now)
	l.history = append(l.history, d)
	if len(l.history) > roomHistoryMax {
		l.history = l.history[1:]
	}
	targets := ps.connectedLocked(nil)
	ps.mu.Unlock()
	h.postToPeers(e, targets, peer.WorkroomsPath, mustJSON(d))
}

// lapseMargin は、参加の有効時間が過ぎる時点から、一覧を作り直すまでの余り（過ぎる前に作り直さないため）
const lapseMargin = 50 * time.Millisecond

// scheduleLapseLocked は、自分の一覧の作り直しを、時点 at（零の時刻なら予約しない）に 1 回だけ予約し直す（ps.mu を持って呼ぶ）
func (ps *peerState) scheduleLapseLocked(h *Hub, at time.Time) {
	if ps.lapseTimer != nil {
		ps.lapseTimer.Stop()
		ps.lapseTimer = nil
	}
	if at.IsZero() {
		return
	}
	ps.lapseTimer = time.AfterFunc(time.Until(at)+lapseMargin, h.kickRooms)
}

// roomChanges は、一覧 was から now への変わった行（名前の順）
func roomChanges(was, now map[string]roomState) []roomChange {
	var out []roomChange
	for name, st := range now {
		if old, ok := was[name]; !ok || old != st {
			out = append(out, roomChange{Name: name, Activity: st.activity, Alive: st.alive})
		}
	}
	for name := range was {
		if _, ok := now[name]; !ok {
			out = append(out, roomChange{Name: name, Removed: true})
		}
	}
	slices.SortFunc(out, func(a, b roomChange) int { return strings.Compare(a.Name, b.Name) })
	return out
}

// peerRoomsGet は、取り直しの口: 手元の印 epoch と番号 since から、差分か全部を答える
func (h *Hub) peerRoomsGet(w http.ResponseWriter, r *http.Request) {
	e := h.entrance.Load()
	if e == nil {
		http.Error(w, "closed", http.StatusServiceUnavailable)
		return
	}
	ps := e.peers
	ps.mu.Lock()
	l := ps.rooms
	answer := roomsAnswer{Epoch: l.epoch, Version: l.version, Full: true}
	since, err := strconv.Atoi(r.URL.Query().Get("since"))
	if err == nil && r.URL.Query().Get("epoch") == l.epoch && since <= l.version {
		if changes, ok := changesSince(l.history, since, l.version); ok {
			answer.Full, answer.Changes = false, changes
		}
	}
	if answer.Full {
		answer.Rows = rowsOf(statesOf(l.rows))
	}
	ps.mu.Unlock()
	writeJSON(w, answer)
}

// changesSince は、番号 since から version までの変わりを 1 つにまとめた物（覚えている変わりで間に合わなければ false）
func changesSince(history []roomDiff, since, version int) ([]roomChange, bool) {
	if since == version {
		return []roomChange{}, true
	}
	i := slices.IndexFunc(history, func(d roomDiff) bool { return d.From == since })
	if i < 0 {
		return nil, false
	}
	last := map[string]roomChange{}
	for _, d := range history[i:] {
		for _, c := range d.Changes {
			last[c.Name] = c
		}
	}
	out := make([]roomChange, 0, len(last))
	for _, c := range last {
		out = append(out, c)
	}
	slices.SortFunc(out, func(a, b roomChange) int { return strings.Compare(a.Name, b.Name) })
	return out, true
}

// --- 相手の一覧の写し ---

// peerRoomsPost は、相手の差分を受ける口: 手元の写しと合えば当て、合わなければ取り直す
func (h *Hub) peerRoomsPost(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	var d roomDiff
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, envelopeBodyMax)).Decode(&d); err != nil || !fitChanges(d.Changes) {
		http.Error(w, "bad workrooms", http.StatusBadRequest)
		return
	}
	w.WriteHeader(http.StatusNoContent)
	e := h.entrance.Load()
	if e == nil {
		return
	}
	ps := e.peers
	ps.mu.Lock()
	c := ps.roomCopyLocked(from)
	matches := c != nil && c.epoch == d.Epoch && c.version == d.From
	kept := matches && ps.applyToCopyLocked(from, d.Changes, d.To)
	ps.mu.Unlock()
	if matches {
		h.tellPeers()
	}
	if !kept {
		go h.refetchRooms(e, from)
	}
}

// applyToCopyLocked は、ペアリングしたホスト hostID の写しに差分の行 changes を当て、番号を to にする。
// 当てたあとの行が roomRowsMax を超えたら、写しを捨てて false（ps.mu を持って、写しがあるときに呼ぶ）
func (ps *peerState) applyToCopyLocked(hostID string, changes []roomChange, to int) bool {
	c := ps.roomCopyLocked(hostID)
	ps.applyChangesLocked(c.rows, changes)
	c.version = to
	if len(c.rows) > roomRowsMax {
		ps.copies[hostID].rooms = nil
		return false
	}
	return true
}

func fitChanges(changes []roomChange) bool {
	if len(changes) > roomRowsMax {
		return false
	}
	for _, c := range changes {
		if !fitsName(c.Name) || (!c.Removed && !knownActivity[c.Activity]) {
			return false
		}
	}
	return true
}

// refetchRooms は、ペアリングしたホスト hostID の一覧を取り直す（fetchOnce）
func (h *Hub) refetchRooms(e *hostEntrance, hostID string) {
	ps := e.peers
	ps.fetchOnce("workrooms "+hostID, func() {
		ps.mu.Lock()
		_, paired := ps.known[hostID]
		epoch, since := "", 0
		if c := ps.roomCopyLocked(hostID); c != nil {
			epoch, since = c.epoch, c.version
		}
		ps.mu.Unlock()
		if paired {
			h.fetchRooms(e, hostID, epoch, since)
		}
	})
}

// fetchOnce は、鍵 key ごとに、fetch を 1 つずつ行う（している間にまた頼まれたら、終わってからもう 1 度。ps.mu を持たずに呼ぶ）
func (ps *peerState) fetchOnce(key string, fetch func()) {
	ps.mu.Lock()
	if ps.fetching[key] != fetchIdle {
		ps.fetching[key] = fetchAgain
		ps.mu.Unlock()
		return
	}
	for {
		ps.fetching[key] = fetchBusy
		ps.mu.Unlock()
		fetch()
		ps.mu.Lock()
		if ps.fetching[key] != fetchAgain {
			delete(ps.fetching, key)
			ps.mu.Unlock()
			return
		}
	}
}

// peerCopy は、ペアリングしたホスト 1 つの写し（まだ取っていない物は nil）
type peerCopy struct {
	rooms   *roomCopy
	plugins *pluginCopy // peer_plugins.go
}

// copyLocked は、ペアリングしたホスト hostID の写しの入れ物（無ければ作る。ps.mu を持って呼ぶ）
func (ps *peerState) copyLocked(hostID string) *peerCopy {
	c := ps.copies[hostID]
	if c == nil {
		c = &peerCopy{}
		ps.copies[hostID] = c
	}
	return c
}

// roomCopyLocked は、ペアリングしたホスト hostID の一覧の写し（無ければ nil。ps.mu を持って呼ぶ）
func (ps *peerState) roomCopyLocked(hostID string) *roomCopy {
	if c := ps.copies[hostID]; c != nil {
		return c.rooms
	}
	return nil
}

// fetchOnce の鍵ごとの様子
const (
	fetchIdle  = 0 // していない（map に無い）
	fetchBusy  = 1 // している
	fetchAgain = 2 // している間にまた頼まれた
)

// fetchRooms は、相手の取り直しの口に頼み、答えで写しを直して窓に知らせる
func (h *Hub) fetchRooms(e *hostEntrance, hostID, epoch string, since int) {
	c, base, ok := h.peerTarget(e, hostID)
	if !ok {
		return
	}
	resp, err := c.Get(base + peer.WorkroomsPath + "?epoch=" + epoch + "&since=" + strconv.Itoa(since))
	if err != nil {
		return
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, envelopeBodyMax))
	resp.Body.Close()
	var a roomsAnswer
	if resp.StatusCode != http.StatusOK || json.Unmarshal(b, &a) != nil || !fitChanges(a.Changes) {
		return
	}
	ps := e.peers
	ps.mu.Lock()
	if _, still := ps.known[hostID]; !still {
		ps.mu.Unlock()
		return
	}
	ps.applyAnswerLocked(hostID, a, since)
	ps.mu.Unlock()
	h.tellPeers()
}

// applyAnswerLocked は、ペアリングしたホスト hostID に番号 since から頼んだ取り直しの答え a で、写しを直す。行が roomRowsMax を超える一覧は持たず、写しを捨てる（取り直しても超えるので、ここからは取り直さない。ps.mu を持って呼ぶ）
func (ps *peerState) applyAnswerLocked(hostID string, a roomsAnswer, since int) {
	cp := ps.roomCopyLocked(hostID)
	switch {
	case a.Full && len(a.Rows) > roomRowsMax:
		ps.copyLocked(hostID).rooms = nil
	case a.Full:
		now := map[string]roomState{}
		for _, row := range a.Rows {
			if fitsName(row.Name) {
				now[row.Name] = receivedState(row.Activity, row.Alive)
			}
		}
		var was map[string]roomEntry
		if cp != nil {
			was = cp.rows
		}
		ps.copyLocked(hostID).rooms = &roomCopy{epoch: a.Epoch, version: a.Version, rows: ps.noteRowsLocked(was, now)}
	case cp != nil && cp.epoch == a.Epoch && cp.version == since:
		ps.applyToCopyLocked(hostID, a.Changes, a.Version)
	}
}

// roomsOfLocked は、ペアリングしたホスト hostID の写しの行（名前の順。写しが無ければ nil。ps.mu を持って呼ぶ）
func (ps *peerState) roomsOfLocked(hostID string) []RoomRow {
	c := ps.roomCopyLocked(hostID)
	if c == nil {
		return nil
	}
	return rowsOf(statesOf(c.rows))
}

// peerClient は、ペアリングしたホスト hostID に、固定した鍵で頼む口
func peerClient(e *hostEntrance, hostID string) *http.Client {
	return peer.Client(e.config.Identity, hostID, int(e.proto.Load()), peerAskTimeout)
}

// --- AI が読む ---

// rowsOf は、ワークルームの名前ごとの様子 rows を、名前の順の行にした物
func rowsOf(rows map[string]roomState) []RoomRow {
	out := make([]RoomRow, 0, len(rows))
	for name, st := range rows {
		out = append(out, RoomRow{Name: name, Activity: st.activity, Alive: st.alive})
	}
	slices.SortFunc(out, func(a, b RoomRow) int { return strings.Compare(a.Name, b.Name) })
	return out
}
