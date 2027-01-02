package server

// 参加者とワークルームのレコード（アクションの結果が持つ物）を読む。常駐だけが持つ参加者の記録は participant_note.go

import (
	"encoding/json"
	"slices"
	"strings"
)

// participantRecord は参加者のレコード（役 participants）のうち、常駐が読む所（core/def/subject.ts の SUBJECT_ROLE_FIELDS）。Workroom は入っているワークルームの id
type participantRecord struct {
	ID          string `json:"id"`
	State       string `json:"state"`
	AI          string `json:"ai"`
	Model       string `json:"model"`
	Env         string `json:"env"`
	SessionName string `json:"sessionName"`
	Link        string `json:"link"`
	Workroom    string `json:"workroom"`
	RequestedAt string `json:"requestedAt"`
	JoinedAt    string `json:"joinedAt"` // 受け入れた時点（受け入れ済みだけ）
	AiUi        string `json:"aiUi"`     // AI の UI（分からなければ空。list_workrooms の行に添える）
}

// 参加者の state の値（core/def/subject.ts の PARTICIPANT_STATES）
const (
	stateRequested = "requested" // 要求中
	stateJoined    = "joined"    // 受け入れ済みで、ワークルームに入っている
)

// accepted は、受け入れ済み（ワークルームに入っている）か
func (s participantRecord) accepted() bool { return s.State == stateJoined }

// sitting は、参加（要求）中か: 要求中か、受け入れ済み
func (s participantRecord) sitting() bool { return s.State == stateRequested || s.accepted() }

// workroomRecord はワークルームのレコード（役 workrooms）のうち、常駐が読む所
type workroomRecord struct {
	SessionRename *bool  `json:"sessionRename,omitempty"`
	ID            string `json:"id"`
	Name          string `json:"name"`
}

// records は参加者のレコードを要求が届いた順に返す
func (h *Hub) records() ([]participantRecord, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.participantsHeld()
}

// participantsHeld は records と同じ（h.mu を持って呼ぶ）
func (h *Hub) participantsHeld() ([]participantRecord, error) {
	raw := h.recordsOfRole("participants")
	records := make([]participantRecord, 0, len(raw))
	for _, body := range raw {
		var r participantRecord
		if err := json.Unmarshal(body, &r); err != nil {
			return nil, err
		}
		records = append(records, r)
	}
	slices.SortStableFunc(records, func(a, b participantRecord) int { return strings.Compare(a.RequestedAt, b.RequestedAt) })
	return records, nil
}

// joinedParticipants は、受け入れ済みの参加者の id の集まり
func (h *Hub) joinedParticipants() map[string]bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.joinedParticipantsHeld()
}

// joinedParticipantsHeld は joinedParticipants と同じ（h.mu を持って呼ぶ。読めなければ空）
func (h *Hub) joinedParticipantsHeld() map[string]bool {
	out, _ := h.readJoinedParticipantsHeld()
	return out
}

// readJoinedParticipantsHeld は、受け入れ済みの参加者の id の集まり。読めなければ err（空の集まりを「誰もいない」と取り違えない所が使う。h.mu を持って呼ぶ）
func (h *Hub) readJoinedParticipantsHeld() (map[string]bool, error) {
	out := map[string]bool{}
	records, err := h.participantsHeld()
	if err != nil {
		return out, err
	}
	for _, r := range records {
		if r.accepted() {
			out[r.ID] = true
		}
	}
	return out, nil
}

// workrooms はワークルームのレコードを返す
func (h *Hub) workrooms() ([]workroomRecord, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.workroomsHeld()
}

// workroomsHeld は workrooms と同じ（h.mu を持って呼ぶ）
func (h *Hub) workroomsHeld() ([]workroomRecord, error) {
	raw := h.recordsOfRole("workrooms")
	rooms := make([]workroomRecord, 0, len(raw))
	for _, body := range raw {
		var r workroomRecord
		if err := json.Unmarshal(body, &r); err != nil {
			return nil, err
		}
		rooms = append(rooms, r)
	}
	return rooms, nil
}

// roomName は、ワークルームの id の名前（無ければ空）
func roomName(rooms []workroomRecord, id string) string {
	for _, r := range rooms {
		if r.ID == id {
			return r.Name
		}
	}
	return ""
}
