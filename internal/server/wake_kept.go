package server

// 起こす知らせの行列を置き場所に残す: 常駐を起動し直しても、まだ渡せたと受けていない知らせを持ち続ける（常駐だけが持つ記録。アクションを通さない）。
// 行列を変えるたびに、残す形が前に書いた物と違えば書く（putWakesLocked）。どの通り道に貸しているか（lentTo・lentPointer）と、流し直す時点（notBefore）は残さない:
// 通り道は起動し直すと開き直し、番号も振り直すので、読み込んだ知らせは貸していない物として流す（渡せたのに結果が届かなかった物は、もう一度渡る）。
// 知らせの番号は残し、起動したら残した物の続きから振る。
// 通り道を開いた AI のプログラムが立てたあとに動かした会話（programSessions。/clear のあとの会話）も残す: 起動し直したあと、通り道は立てたときのセッション id で開き直すので、
// 覚えが無いと、/clear のあとの会話の参加者には、次のフックまで知らせが届かない

import (
	"cmp"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 置き場所の常駐だけが持つ記録のうち、起こす知らせの行列と、AI のプログラムの後の会話の名前
const (
	wakeQueueRecord       = "wake-queue"
	programSessionsRecord = "program-sessions"
)

// keptWake は、置き場所に残す知らせ 1 つ（wakeItem のうち、起動し直しても意味のある所）
type keptWake struct {
	Seq         int64          `json:"seq"`
	Participant string         `json:"participant"`
	Kind        string         `json:"kind"`
	Line        string         `json:"line"`
	Head        string         `json:"head,omitempty"`
	Peer        string         `json:"peer,omitempty"`
	AsUser      bool           `json:"asUser,omitempty"`
	Body        string         `json:"body,omitempty"`
	Pointed     bool           `json:"pointed,omitempty"`
	ReplyOnly   bool           `json:"replyOnly,omitempty"`
	Awaited     []keptAwaited  `json:"awaited,omitempty"`
	Envelope    string         `json:"envelope,omitempty"`
	From        string         `json:"from,omitempty"`
	FromRoom    string         `json:"fromRoom,omitempty"`
	ToRoom      string         `json:"toRoom,omitempty"`
	Gist        string         `json:"gist,omitempty"`
	Pinned      bool           `json:"pinned,omitempty"`
	Undelivered bool           `json:"undelivered,omitempty"`
	Handoff     engine.WorkKey `json:"handoff,omitzero"`
}

// keptAwaited は、残す知らせの、知らせた時のアノテーション 1 つ（awaitedRef）
type keptAwaited struct {
	Page    string          `json:"page,omitempty"`
	Subject string          `json:"subject,omitempty"`
	Record  string          `json:"record,omitempty"`
	Body    json.RawMessage `json:"body"`
}

func keepWake(it wakeItem) keptWake {
	k := keptWake{Seq: it.seq, Participant: it.participant, Kind: it.kind, Line: it.line, Head: it.head, Peer: it.peer, AsUser: it.asUser, Body: it.body,
		Pointed: it.pointed, ReplyOnly: it.replyOnly, Envelope: it.envelope, From: it.from, FromRoom: it.fromRoom, ToRoom: it.toRoom, Gist: it.gist,
		Pinned: it.pinned, Undelivered: it.undelivered, Handoff: it.handoff}
	for _, a := range it.awaited {
		ka := keptAwaited{Page: a.page, Body: a.body}
		if a.record != nil {
			ka.Subject, ka.Record = a.record.Subject, a.record.Record
		}
		k.Awaited = append(k.Awaited, ka)
	}
	return k
}

func (k keptWake) item() wakeItem {
	it := wakeItem{seq: k.Seq, participant: k.Participant, kind: k.Kind, line: k.Line, head: k.Head, peer: k.Peer, asUser: k.AsUser, body: k.Body,
		pointed: k.Pointed, replyOnly: k.ReplyOnly, envelope: k.Envelope, from: k.From, fromRoom: k.FromRoom, toRoom: k.ToRoom, gist: k.Gist,
		pinned: k.Pinned, undelivered: k.Undelivered, handoff: k.Handoff}
	for _, a := range k.Awaited {
		ref := awaitedRef{page: a.Page, body: a.Body}
		if a.Record != "" {
			ref.record = &storage.RecordKey{Subject: a.Subject, Record: a.Record}
		}
		it.awaited = append(it.awaited, ref)
	}
	return it
}

// loadWakes は、置き場所に残した起こす知らせの行列を読み込み、知らせの番号を残した物の続きにする（読めない記録は捨てて、ログに残す。h を作るときに呼ぶ）
func (h *Hub) loadWakes() error {
	body, err := h.store.ResidentRecord(user, wakeQueueRecord)
	if err != nil || body == nil {
		return err
	}
	var kept []keptWake
	if err := json.Unmarshal(body, &kept); err != nil {
		fmt.Fprintln(os.Stderr, "could not read the kept wakes (dropped them):", err)
		return nil
	}
	h.wakeQueue = map[string][]wakeItem{}
	for _, k := range kept {
		if k.Participant == "" || k.Line == "" {
			continue
		}
		h.wakeQueue[k.Participant] = append(h.wakeQueue[k.Participant], k.item())
		h.wakeSeq = max(h.wakeSeq, k.Seq)
	}
	h.wakesKept = body
	return nil
}

// keptProgram は、置き場所に残す AI のプログラム 1 つの後の会話（programSessions）
type keptProgram struct {
	Host     string    `json:"host"`
	Space    string    `json:"space,omitempty"`
	Session  string    `json:"session"`
	At       time.Time `json:"at"`
	Sessions []string  `json:"sessions"`
}

// loadProgramSessions は、置き場所に残した AI のプログラムの後の会話を読み込む（読めない記録は捨てて、ログに残す。h を作るときに呼ぶ）
func (h *Hub) loadProgramSessions() error {
	body, err := h.store.ResidentRecord(user, programSessionsRecord)
	if err != nil || body == nil {
		return err
	}
	var kept []keptProgram
	if err := json.Unmarshal(body, &kept); err != nil {
		fmt.Fprintln(os.Stderr, "could not read the kept later sessions (dropped them):", err)
		return nil
	}
	h.programSessions = map[startedProgram]programSessions{}
	for _, k := range kept {
		got := programSessions{sessions: map[string]bool{}, at: k.At}
		for _, s := range k.Sessions {
			got.sessions[s] = true
		}
		h.programSessions[startedProgram{aiProgram{k.Host, k.Space}, k.Session}] = got
	}
	h.programsKept = body
	return nil
}

// saveProgramSessionsLocked は、AI のプログラムの後の会話を、前に書いた物と違えば置き場所に書く（書けなければログに残す。h.mu を持って呼ぶ）
func (h *Hub) saveProgramSessionsLocked() {
	kept := []keptProgram{}
	for p, got := range h.programSessions {
		k := keptProgram{Host: p.program.Host, Space: p.program.Space, Session: p.session, At: got.at, Sessions: []string{}}
		for s := range got.sessions {
			k.Sessions = append(k.Sessions, s)
		}
		slices.Sort(k.Sessions)
		kept = append(kept, k)
	}
	slices.SortFunc(kept, func(a, b keptProgram) int {
		return cmp.Or(a.At.Compare(b.At), cmp.Compare(a.Host, b.Host), cmp.Compare(a.Space, b.Space), cmp.Compare(a.Session, b.Session))
	})
	body, err := json.Marshal(kept)
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not save the later sessions:", err)
		return
	}
	if string(body) == string(h.programsKept) {
		return
	}
	if err := h.store.PutResidentRecord(user, programSessionsRecord, body); err != nil {
		fmt.Fprintln(os.Stderr, "could not save the later sessions:", err)
		return
	}
	h.programsKept = body
}

// putWakesLocked は、参加者 id の行列を q にし（空なら外す）、残す形が変わったら置き場所に書く（h.mu を持って呼ぶ）
func (h *Hub) putWakesLocked(id string, q []wakeItem) {
	if len(q) == 0 {
		delete(h.wakeQueue, id)
	} else {
		if h.wakeQueue == nil {
			h.wakeQueue = map[string][]wakeItem{}
		}
		h.wakeQueue[id] = q
	}
	h.saveWakesLocked()
}

// saveWakesLocked は、行列の残す形を番号の順に並べ、前に書いた物と違えば置き場所に書く（書けなければログに残す。メモリの行列はそのまま使う。h.mu を持って呼ぶ）
func (h *Hub) saveWakesLocked() {
	kept := []keptWake{}
	for _, q := range h.wakeQueue {
		for _, it := range q {
			kept = append(kept, keepWake(it))
		}
	}
	slices.SortFunc(kept, func(a, b keptWake) int { return cmp.Compare(a.Seq, b.Seq) })
	body, err := json.Marshal(kept)
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not save the wakes:", err)
		return
	}
	if string(body) == string(h.wakesKept) {
		return
	}
	if err := h.store.PutResidentRecord(user, wakeQueueRecord, body); err != nil {
		fmt.Fprintln(os.Stderr, "could not save the wakes:", err)
		return
	}
	h.wakesKept = body
}
