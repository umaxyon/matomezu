package server

// AI の list_workrooms（GET /api/ai/workrooms）: AI 用ホストリスト・名前で探す・ホストごとの続き。ほかのホストのワークルームは、peer_rooms.go が持つ写しから答える（相手に聞かない）

import (
	"fmt"
	"maps"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

// AI 用ホストリストに載せるこのホストのワークルームの値（core/settings.ts の LISTED_WORKROOMS）のうち、最近の hostListRows 件だけ
const listedRecent = "recent"

const (
	hostListRows = 5  // AI 用ホストリストに、ホストごとに並べる行の数（様子が最近変わった物から）
	pageRows     = 50 // 続きを読む口が 1 回に答える行の数（名前の順）
)

// WorkroomsQuery は、list_workrooms の問い: 引数なしなら AI 用ホストリスト、Name ならその名前のいる所、Paged（offset を付けた）か Host ならそのホストを名前の順に Offset から
type WorkroomsQuery struct {
	Host   string
	Name   string
	Offset int
	Paged  bool
}

// aiHostList は、AI 用ホストリスト: このホストのワークルーム（設定が recent なら最近の hostListRows 件）と残りの数、AI 用ホストリストに載せるペアリングしたホスト
// （「ほかのホストとつなぐ」が入のときだけ）。並びは様子が変わった新しい順
type aiHostList struct {
	OK        bool             `json:"ok"`
	Workrooms []RoomRow        `json:"workrooms"`
	More      int              `json:"more"`
	Hosts     *[]hostListEntry `json:"hosts,omitempty"` // 「ほかのホストとつなぐ」が切なら無し（載せるホストが無ければ空の並び）
}

// hostListEntry は、AI 用ホストリストのペアリングしたホスト 1 つ: ホストエイリアス（send_message の host に書く値）、つながっているか、
// 画面のポートと OS（同じ機の常駐を見分ける。分からなければ無し）、最近の hostListRows 件と残りの数
type hostListEntry struct {
	Name       string    `json:"name"`
	Connected  bool      `json:"connected"`
	ScreenPort int       `json:"screenPort,omitempty"`
	OS         HostOS    `json:"os,omitempty"`
	Workrooms  []RoomRow `json:"workrooms"`
	More       int       `json:"more"`
}

// workroomsNamed は、名前で引いた答え: その名前のワークルームのある所（このホストは host を書かない。AI 用ホストリストに載せないホストも入る）
type workroomsNamed struct {
	OK    bool        `json:"ok"`
	Found []foundRoom `json:"found"`
}

type foundRoom struct {
	Host     string `json:"host,omitempty"`
	Name     string `json:"name"`
	Activity string `json:"activity"`
	Alive    string `json:"alive"`
	AiUi     string `json:"aiUi,omitempty"` // このホストの行で、分かるときだけ
}

// workroomsPage は、1 つのホストを名前の順に読んだ答え（このホストなら host と connected を書かない）と、そのあとに残る数と続きの offset
type workroomsPage struct {
	OK        bool      `json:"ok"`
	Host      string    `json:"host,omitempty"`
	Connected *bool     `json:"connected,omitempty"`
	Workrooms []RoomRow `json:"workrooms"`
	More      int       `json:"more"`
	Next      *int      `json:"next,omitempty"` // 続きを読む offset（残りがあるときだけ）
}

// orderedRoom は、様子が変わった順の番号つきの行
type orderedRoom struct {
	RoomRow
	seq uint64
}

// byRecent は、様子が変わった新しい順（同じなら名前の順）に並べる
func byRecent(rows []orderedRoom) []orderedRoom {
	slices.SortFunc(rows, func(a, b orderedRoom) int {
		switch {
		case a.seq > b.seq:
			return -1
		case a.seq < b.seq:
			return 1
		}
		return strings.Compare(a.Name, b.Name)
	})
	return rows
}

// headOf は、並べた行の先頭 n 件（n が負なら全部）と残りの数
func headOf(rows []orderedRoom, n int) ([]RoomRow, int) {
	if n < 0 || n > len(rows) {
		n = len(rows)
	}
	out := make([]RoomRow, 0, n)
	for _, r := range rows[:n] {
		out = append(out, r.RoomRow)
	}
	return out, len(rows) - n
}

// pageOf は、名前の順の行 rows の offset からの pageRows 件の答え（そのあとに残る数と、残りがあれば続きの offset）
func pageOf(rows []RoomRow, offset int) workroomsPage {
	offset = max(0, min(offset, len(rows)))
	end := min(len(rows), offset+pageRows)
	out := workroomsPage{OK: true, Workrooms: slices.Clone(rows[offset:end]), More: len(rows) - end}
	if out.More > 0 {
		out.Next = &end
	}
	return out
}

// entriesOf は、一覧の行を番号つきで
func entriesOf(rows map[string]roomEntry) []orderedRoom {
	out := make([]orderedRoom, 0, len(rows))
	for name, r := range rows {
		out = append(out, orderedRoom{RoomRow{Name: name, Activity: r.state.activity, Alive: r.state.alive}, r.seq})
	}
	return out
}

// ownSeqs は、自分の一覧（refreshRooms が直す）の行の番号（入口が無ければ空）
func (h *Hub) ownSeqs() map[string]roomEntry {
	e := h.entrance.Load()
	if e == nil {
		return nil
	}
	e.peers.mu.Lock()
	defer e.peers.mu.Unlock()
	return maps.Clone(e.peers.rooms.rows)
}

// seqOf は、自分の一覧 known での行 name の番号。まだ載っていない行は、いちばん新しい物とする。sameState なら、様子 state の違う行も新しい物とする
func seqOf(known map[string]roomEntry, name string, state roomState, sameState bool) uint64 {
	if r, ok := known[name]; ok && (!sameState || r.state == state) {
		return r.seq
	}
	return math.MaxUint64
}

// ownRooms は、このホストの今の一覧（参加の確定した AI のいるワークルーム。AI の UI が分かれば添える）を、様子が変わった順の番号つきで
func (h *Hub) ownRooms() ([]orderedRoom, error) {
	list, err := h.roomsNow(time.Now())
	if err != nil {
		return nil, err
	}
	known := h.ownSeqs()
	out := make([]orderedRoom, 0, len(list.states))
	for name, st := range list.states {
		out = append(out, orderedRoom{RoomRow{Name: name, Activity: st.activity, Alive: st.alive, AiUi: list.uis[name]}, seqOf(known, name, st, true)})
	}
	return out, nil
}

// pairedRooms は、ペアリングしたホストみなの写し（つながっているホストだけ行がある。ps.mu を 1 度持って、つながりと行を同じ時点で読む）
type pairedRooms struct {
	hostID     string
	label      string
	connected  bool
	screenPort int
	os         HostOS
	listed     bool
	rows       []orderedRoom
}

func (h *Hub) pairedRoomsNow() []pairedRooms {
	e := h.entrance.Load()
	if e == nil || !h.HostStatus().Open {
		return nil
	}
	ps := e.peers
	ps.mu.Lock()
	defer ps.mu.Unlock()
	labels := ps.labelsLocked()
	out := make([]pairedRooms, 0, len(ps.known))
	for id, r := range ps.known {
		p := pairedRooms{hostID: id, label: labels[id], listed: r.Listed != hostHidden, rows: []orderedRoom{}}
		if l := ps.live[id]; l != nil && l.State == PeerConnected {
			p.connected, p.screenPort, p.os = true, l.ScreenPort, l.OS
			if c := ps.roomCopyLocked(id); c != nil {
				p.rows = entriesOf(c.rows)
			}
		}
		out = append(out, p)
	}
	slices.SortFunc(out, func(a, b pairedRooms) int { return strings.Compare(a.label, b.label) })
	return out
}

// Workrooms は、AI が送れるワークルームの一覧（aiHostList・workroomsNamed・workroomsPage か、断りの MessageSent）。ほかのホストは写しから答える（相手に聞かない）
func (h *Hub) Workrooms(q WorkroomsQuery) (any, error) {
	if q.Name != "" && (q.Host != "" || q.Paged) {
		return MessageSent{Reason: "bad-args", Detail: "name is given alone, without host or offset"}, nil
	}
	if q.Name != "" {
		return h.workroomsNamed(q.Name)
	}
	if q.Host != "" {
		return h.hostPage(q.Host, q.Offset)
	}
	own, err := h.ownRooms()
	if err != nil {
		return nil, err
	}
	if q.Paged {
		return pageOf(nameOrder(own), q.Offset), nil
	}
	limit := -1
	if settings, _ := h.Data(); settings != nil {
		if s, err := h.engine.HostSettingsOf(settings); err == nil && s.ListedWorkrooms == listedRecent {
			limit = hostListRows
		}
	}
	out := aiHostList{OK: true}
	out.Workrooms, out.More = headOf(byRecent(own), limit)
	if paired := h.pairedRoomsNow(); paired != nil {
		hosts := []hostListEntry{}
		for _, p := range paired {
			if !p.listed {
				continue
			}
			o := hostListEntry{Name: p.label, Connected: p.connected, ScreenPort: p.screenPort, OS: p.os}
			o.Workrooms, o.More = headOf(byRecent(p.rows), hostListRows)
			hosts = append(hosts, o)
		}
		out.Hosts = &hosts
	}
	return out, nil
}

// nameOrder は、行を名前の順に
func nameOrder(rows []orderedRoom) []RoomRow {
	out := make([]RoomRow, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.RoomRow)
	}
	slices.SortFunc(out, func(a, b RoomRow) int { return strings.Compare(a.Name, b.Name) })
	return out
}

// workroomsNamed は、名前 name のワークルームのある所: このホストと、ペアリングしたホストみな（AI 用ホストリストに載せないホストも）
func (h *Hub) workroomsNamed(name string) (any, error) {
	own, err := h.ownRooms()
	if err != nil {
		return nil, err
	}
	out := workroomsNamed{OK: true, Found: []foundRoom{}}
	for _, r := range own {
		if r.Name == name {
			out.Found = append(out.Found, foundRoom{Name: r.Name, Activity: r.Activity, Alive: r.Alive, AiUi: r.AiUi})
		}
	}
	for _, p := range h.pairedRoomsNow() {
		for _, r := range p.rows {
			if r.Name == name {
				out.Found = append(out.Found, foundRoom{Host: p.label, Name: r.Name, Activity: r.Activity, Alive: r.Alive})
			}
		}
	}
	return out, nil
}

// hostPage は、ホストエイリアス host のペアリングしたホストの写しを、名前の順に offset から（つながっていなければ行なし）
func (h *Hub) hostPage(host string, offset int) (any, error) {
	_, target, refused := h.pairedByLabel(host)
	if target == nil {
		return refused, nil
	}
	for _, p := range h.pairedRoomsNow() {
		if p.hostID == target.HostID {
			out := pageOf(nameOrder(p.rows), offset)
			out.Host, out.Connected = host, &p.connected
			return out, nil
		}
	}
	return MessageSent{Reason: reasonUnknownHost, Detail: "no paired host is named " + host}, nil // 引いたあとにペアリングを解かれた
}

// hostsWithRoom は、名前 name のワークルームのあるペアリングしたホストのホストエイリアス（名前の順。AI 用ホストリストに載せないホストも）
func (h *Hub) hostsWithRoom(name string) []string {
	var out []string
	for _, p := range h.pairedRoomsNow() {
		if slices.ContainsFunc(p.rows, func(r orderedRoom) bool { return r.Name == name }) {
			out = append(out, p.label)
		}
	}
	return out
}

// sendableClause は、断りに添える送れる先の句: このホストの名前の並び names（参加の確定した AI のいるワークルーム）の、様子が変わった順の最近の hostListRows 件
// （残りがあれば、その数と、全部を読む口 readAll）。names が無ければ none
func (h *Hub) sendableClause(names []string, readAll, none string) string {
	if len(names) == 0 {
		return none
	}
	known := h.ownSeqs()
	rows := make([]orderedRoom, 0, len(names))
	for _, n := range names {
		rows = append(rows, orderedRoom{RoomRow{Name: n}, seqOf(known, n, roomState{}, false)})
	}
	head, more := headOf(byRecent(rows), hostListRows)
	shown := make([]string, 0, len(head))
	for _, r := range head {
		shown = append(shown, r.Name)
	}
	out := "you can send to: " + strings.Join(shown, ", ")
	if more > 0 {
		out += fmt.Sprintf(" and %d more (%s lists them all)", more, readAll)
	}
	return out
}

// pairedByLabel は、ホストエイリアス label のペアリングしたホストを引く。引けなければ target は nil で、AI への断り（host-closed・unknown-host）を返す
func (h *Hub) pairedByLabel(label string) (*hostEntrance, *pairedHostRecord, MessageSent) {
	e := h.entrance.Load()
	if e == nil {
		return nil, nil, MessageSent{Reason: reasonHostClosed, Detail: settingOff}
	}
	if !h.HostStatus().Open {
		return nil, nil, MessageSent{Reason: reasonHostClosed, Detail: h.notOpen()}
	}
	target, labels := e.peers.byLabel(label)
	if target == nil {
		return e, nil, MessageSent{Reason: reasonUnknownHost, Detail: unknownHostDetail(label, labels)}
	}
	return e, target, MessageSent{}
}

// unknownHostDetail は、ホストエイリアス label のペアリングしたホストが無いときの、AI への断り（ペアリングしたホストのエイリアス labels を添える）
func unknownHostDetail(label string, labels []string) string {
	if len(labels) == 0 {
		return "no paired host is named " + label + "; this host is paired with no host"
	}
	return "no paired host is named " + label + "; the paired hosts are: " + strings.Join(labels, ", ")
}

func (o Options) aiWorkrooms(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	query := WorkroomsQuery{Host: q.Get("host"), Name: q.Get("name")}
	if v := q.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			http.Error(w, "bad offset", http.StatusBadRequest)
			return
		}
		query.Offset, query.Paged = n, true
	}
	out, err := o.Hub.Workrooms(query)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, out)
}
