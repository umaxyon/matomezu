package server

// 起こす知らせのキューを置き場所に残す: 常駐を起動し直しても、まだ渡せたと受けていない知らせを持ち続ける（常駐だけが持つ記録。アクションを通さない）。
// キューを変えるたびに、残す形が前に書いた物と違えば書く（putWakesLocked）。どの通り道に貸しているか（lentTo・lentPointer）と、流し直す時点（notBefore）は残さない:
// 通り道は起動し直すと開き直し、番号も振り直すので、読み込んだ知らせは貸していない物として流す（渡せたのに結果が届かなかった物は、もう一度渡る）。
// 知らせの番号は残し、起動したら残した物の続きから振る。
// 通り道を開いたあとに同じプログラムが動かした会話（programSessions）も残す。通り道が最初のセッション id で開き直しても、その後の会話の参加者に届けるため。

import (
	"cmp"
	"encoding/json"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// 置き場所の常駐だけが持つ記録のうち、起こす知らせのキューと、AI のプログラムの後の会話の名前
const (
	wakeQueueRecord       = "wake-queue"
	programSessionsRecord = "program-sessions"
)

// keptWake は、置き場所に残す知らせ 1 つ（wakeItem のうち、起動し直しても意味のある所）
type keptWake struct {
	Seq            int64          `json:"seq"`
	Participant    string         `json:"participant"`
	Kind           string         `json:"kind"`
	Line           string         `json:"line"`
	Head           string         `json:"head,omitempty"`
	Peer           string         `json:"peer,omitempty"`
	AsUser         bool           `json:"asUser,omitempty"`
	Body           string         `json:"body,omitempty"`
	Pointed        bool           `json:"pointed,omitempty"`
	ReplyOnly      bool           `json:"replyOnly,omitempty"`
	WokenAt        time.Time      `json:"wokenAt,omitzero"`
	Unread         bool           `json:"unread,omitempty"`
	Awaited        []keptAwaited  `json:"awaited,omitempty"`
	Envelope       string         `json:"envelope,omitempty"`
	From           string         `json:"from,omitempty"`
	FromRoom       string         `json:"fromRoom,omitempty"`
	ToRoom         string         `json:"toRoom,omitempty"`
	Gist           string         `json:"gist,omitempty"`
	Pinned         bool           `json:"pinned,omitempty"`
	Unapproved     *keptPending   `json:"unapproved,omitempty"`
	CancelEnvelope string         `json:"cancelEnvelope,omitempty"`
	Undelivered    bool           `json:"undelivered,omitempty"`
	Failed         *keptReceive   `json:"failed,omitempty"`
	Handoff        engine.WorkKey `json:"handoff,omitzero"`
	Replied        time.Time      `json:"replied,omitzero"`
	Unheard        bool           `json:"unheard,omitempty"`
	IfReplaced     ifReplaced     `json:"ifReplaced,omitzero"`
	Superseded     bool           `json:"superseded,omitempty"`
	MergeOf        *mergeOf       `json:"mergeOf,omitempty"`
	Event          string         `json:"event,omitempty"`
	RepliedText    string         `json:"repliedText,omitempty"`
}

// keptAwaited は、残す知らせの、応えを待つアノテーション 1 つの、付いている所と id（awaitedRef）
type keptAwaited struct {
	Page    string          `json:"page,omitempty"`
	Subject string          `json:"subject,omitempty"`
	Record  string          `json:"record,omitempty"`
	Book    string          `json:"book,omitempty"`
	ID      string          `json:"id,omitempty"`
	Body    json.RawMessage `json:"body,omitempty"` // id を持たない行が持つ、アノテーションの全部（id はここから読む。書かない）
}

func keepWake(it wakeItem) keptWake {
	k := keptWake{Seq: it.seq, Participant: it.participant, Kind: it.kind, Line: it.line, Head: it.head, Peer: it.peer, AsUser: it.asUser, Body: it.body,
		Pointed: it.pointed, ReplyOnly: it.replyOnly, WokenAt: it.wokenAt, Unread: it.unread, Envelope: it.envelope, From: it.from, FromRoom: it.fromRoom, ToRoom: it.toRoom, Gist: it.gist,
		Pinned: it.pinned, CancelEnvelope: it.cancelEnvelope, Handoff: it.handoff, Replied: it.replied, Unheard: it.unheard, IfReplaced: it.ifReplaced, Superseded: it.superseded, MergeOf: it.mergeOf,
		Undelivered: it.undelivered, Failed: keepFailed(it.failed), Event: it.event, RepliedText: it.repliedText}
	if it.unapproved != nil {
		p := keepPending(*it.unapproved)
		k.Unapproved = &p
	}
	for _, a := range it.awaited {
		ka := keptAwaited{Page: a.page, Book: a.book, ID: a.id}
		if a.record != nil {
			ka.Subject, ka.Record = a.record.Subject, a.record.Record
		}
		k.Awaited = append(k.Awaited, ka)
	}
	return k
}

func (k keptWake) item() wakeItem {
	it := wakeItem{seq: k.Seq, participant: k.Participant, kind: k.Kind, line: k.Line, head: k.Head, peer: k.Peer, asUser: k.AsUser, body: k.Body,
		pointed: k.Pointed, replyOnly: k.ReplyOnly, wokenAt: k.WokenAt, unread: k.Unread, envelope: k.Envelope, from: k.From, fromRoom: k.FromRoom, toRoom: k.ToRoom, gist: k.Gist,
		pinned: k.Pinned, cancelEnvelope: k.CancelEnvelope, handoff: k.Handoff, replied: k.Replied, unheard: k.Unheard, ifReplaced: k.IfReplaced, superseded: k.Superseded, mergeOf: k.MergeOf,
		undelivered: k.Undelivered, failed: k.Failed.failed(), event: k.Event, repliedText: k.RepliedText}
	if k.Unapproved != nil {
		p := k.Unapproved.pending()
		it.unapproved = &p
	}
	for _, a := range k.Awaited {
		ref := awaitedRef{page: a.Page, book: a.Book, id: cmp.Or(a.ID, annotationID(a.Body))}
		if a.Record != "" {
			ref.record = &storage.RecordKey{Subject: a.Subject, Record: a.Record}
		}
		it.awaited = append(it.awaited, ref)
	}
	return it
}

// loadWakes は、置き場所に残した起こす知らせのキューを読み込み、知らせの番号を残した物の続きにする（h を作るときに呼ぶ）
func (h *Hub) loadWakes() error {
	var kept []keptWake
	body, err := loadResident(h.store, wakeQueueRecord, &kept)
	if err != nil || body == nil {
		return err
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

// putWakesLocked は、参加者 id のキューを q にし（空なら外す）、残す形が変わったら置き場所に書く（h.mu を持って呼ぶ）。
// ほかのホストから届いた、印の外れた 1 通は、キューに置かずに承認待ちへ移す（承認の前に AI に渡さない。通り道に貸している物は戻ってから、呼び出しの結果に載せた物は渡らなかったと分かってから）
func (h *Hub) putWakesLocked(id string, q []wakeItem) {
	q = h.holdUnmarkedHeld(q)
	if len(q) == 0 {
		delete(h.wakeQueue, id)
	} else {
		if h.wakeQueue == nil {
			h.wakeQueue = map[string][]wakeItem{}
		}
		h.wakeQueue[id] = q
	}
	kept := []keptWake{}
	for _, q := range h.wakeQueue {
		for _, it := range q {
			kept = append(kept, keepWake(it))
		}
	}
	slices.SortFunc(kept, func(a, b keptWake) int { return cmp.Compare(a.Seq, b.Seq) })
	putResident(h.store, wakeQueueRecord, kept, &h.wakesKept)
	h.noteWaitingWakesLocked(id)
}

// holdUnmarkedHeld は、キュー q から、印の外れた、まだ渡していない 1 通を承認待ちへ移し、残りを返す。送り先の参加者が外れていれば、移さずに終わらせる（h.mu を持って呼ぶ）
func (h *Hub) holdUnmarkedHeld(q []wakeItem) []wakeItem {
	return slices.DeleteFunc(q, func(it wakeItem) bool {
		if it.unapproved == nil || it.asUser || it.lentTo != 0 || !it.replied.IsZero() {
			return false
		}
		p := *it.unapproved
		p.Receiver = it.participant
		h.replies.forget(p.ID)
		if h.acceptedHeld(p.Receiver) {
			h.addPendingHeld(p)
		} else {
			h.endUnapprovedHeld(p, dropLeft)
		}
		return true
	})
}

// keptProgram は、置き場所に残す AI のプログラム 1 つの後の会話（programSessions）
type keptProgram struct {
	Host     string    `json:"host"`
	Space    string    `json:"space,omitempty"`
	Session  string    `json:"session"`
	At       time.Time `json:"at"`
	Sessions []string  `json:"sessions"`
}

// loadProgramSessions は、置き場所に残した AI のプログラムの後の会話を読み込む（h を作るときに呼ぶ）
func (h *Hub) loadProgramSessions() error {
	var kept []keptProgram
	body, err := loadResident(h.store, programSessionsRecord, &kept)
	if err != nil || body == nil {
		return err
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

// saveProgramSessionsLocked は、AI のプログラムの後の会話を、前に書いた物と違えば置き場所に書く（h.mu を持って呼ぶ）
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
	putResident(h.store, programSessionsRecord, kept, &h.programsKept)
}

// markKeptEnvelopesSeen は、読み込んだキューと承認待ちが運んだ封筒の id を、入れた封筒として覚え直す（封筒の id の覚えは残さないので、
// ほかのホストが未配達を送り直したときに、残した物と二重に入らないようにする。h を作るとき、読み込んだあとに呼ぶ）
func (h *Hub) markKeptEnvelopesSeen() {
	for _, q := range h.wakeQueue {
		for _, it := range q {
			switch {
			case it.kind == wakeMessage && it.envelope != "":
				h.markSeenHeld(it.envelope)
			case it.cancelEnvelope != "":
				h.markSeenHeld(it.cancelEnvelope)
			}
		}
	}
	for _, p := range h.pending {
		h.markSeenHeld(p.ID)
	}
}
