package server

// AI の参加: AI（MCP の join）が参加を頼む口。
// 参加を頼むと、参加者を作るアクションを行う（どのアクションかは、アクションの定義が runsWhenAIJoins で名乗る）。受け入れ済みの参加者が頼み直したら、頼み直しを書くアクション（役 rejoin-participant）を、利用者としてその参加者のレコードに行う（何を書き換えるかはアクションが決める）。利用者は、要求中の参加者を画面のしおりで見る。
// 同じ AI（参加の id・link・ai と env と sessionName が同じ）の要求が答えを待っている間は、頼み直しを断る（already-requested）。ただし、その要求のセッションが終わっていれば、
// 知らせずに要求を消して（セッションが終わったときに行うアクション。runsWhenAIEnds）、新しい要求を受ける。
// 同じ ai・env・sessionName の受け入れ済みの参加者がいれば、その参加者を使う（already-participating）。ただし、その参加者のセッションが終わっていれば、退室させずに新しい要求を受ける
// （ワークルームの名前を書いていなければ、その参加者のワークルームの続きの要求にする）。
//
//	POST /api/ai/join  {"ai", "model", "env", "sessionName", "link", "sessionId", "workroom", "adeWorkspace", "aiUi", "repository"} 参加を頼む。{"ok", "participant"}、または弾いた理由 {"ok": false, "reason", "detail"}
//
// workroom は、AI が続けたい（またはその名前で始めたい）ワークルームの名前。その名前の受け入れ済みの参加者がいて、生きていれば断る（workroom-in-use）。
// そうでなければ、名前を添えた参加の要求を出す。引き継ぐか新しく始めるかは、利用者が受け入れのダイアログで選ぶ。
// 呼び出しの参加者が決まっているか、同じ link の頼みは、これを見ずに、受け入れ済みの参加者のまま答える（参加の id の持ち主は、生きていなくても続けられる）

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/engine"
)

// JoinRequest は AI の参加の頼み。Participant は呼び出しに付いていた参加の id（無ければ空）
type JoinRequest struct {
	AI              string `json:"ai"`
	Model           string `json:"model"`
	Env             string `json:"env"`
	SessionName     string `json:"sessionName"`
	Link            string `json:"link"`
	SessionID       string `json:"sessionId"`
	Workroom        string `json:"workroom"`
	AdeWorkspace    string `json:"adeWorkspace"` // AI が動いている ADE のワークスペースの名前（MCP が clients/ade の部品に訊いて添える。分からなければ空）
	AiUi            string `json:"aiUi"`         // 利用者がその会話と話している AI の UI（MCP が clients の部品で決めて添える。分からなければ空。値は参加の要求のアクションが確かめる）
	Repository      string `json:"repository"`   // AI の作業フォルダに Git のリポジトリがあるか（MCP が添える。aiwire.RepositoryFound・RepositoryNone。空と知らない値は、分からない）
	Participant     string `json:"-"`
	Host            string `json:"-"` // AI のプログラムのプロセス id（MCP が X-Matomezu-Host で添える。送り先エッジに書く物。watch.go）
	HostSpace       string `json:"-"` // Host が通じる範囲の印（X-Matomezu-Host-Space）
	HostSession     string `json:"-"` // AI のプログラムが MCP を立てたときのセッション id（MCP が X-Matomezu-Host-Session で添える。送り先エッジに書く物。watch.go）
	SessionPid      string `json:"-"` // セッションと同じだけ生きるプロセスの id（MCP が X-Matomezu-Session-Pid で名乗る。退室の見張りの宛て）
	SessionPidSpace string `json:"-"` // そのプロセス id が通じる範囲の印（X-Matomezu-Session-Pid-Space）
}

// Joined は参加の頼みの結果。弾いたり断られたりしたら OK は false で、Reason と Detail に理由
type Joined struct {
	OK          bool   `json:"ok"`
	Participant string `json:"participant,omitempty"`
	Reason      string `json:"reason,omitempty"`
	Detail      string `json:"detail,omitempty"`
}

// askedArgs は、参加の要求のアクションに渡す、頼んだ AI についての引数（画面で受け入れる道と、入り直しの link で入り直す道で同じにする）。
// ADE のワークスペース・望むワークルームの名前は、画面で受け入れる道だけが足す
func (req JoinRequest) askedArgs() map[string]any {
	args := map[string]any{"ai": req.AI, "model": req.Model, "env": req.Env}
	if req.Link != "" { // 参加の id で頼み直したときは無い（参加の要求は link を求めるので、空なら断られる）
		args["link"] = req.Link
	}
	if req.SessionName != "" {
		args["sessionName"] = req.SessionName
	}
	if req.AiUi != "" {
		args["aiUi"] = req.AiUi
	}
	return args
}

// requestArgs は、画面で受け入れる道で参加の要求のアクションに渡す引数: askedArgs に、ADE のワークスペース workspace と望むワークルームの名前 wanted（空なら渡さない）を足す。
// 名前は core の JOIN_ARG_NAMES の物だけ（テストが見張る）
func (req JoinRequest) requestArgs(workspace, wanted string) map[string]any {
	args := req.askedArgs()
	if workspace != "" {
		args["adeWorkspace"] = workspace
	}
	if wanted != "" {
		args["wantedName"] = wanted
	}
	return args
}

// AIJoin は AI の参加の頼みを受ける。同じ link か参加の id の受け入れ済みの参加者が既にあれば、その参加者のまま答える。要求中なら断る（セッションが終わっていれば消して受ける）
func (h *Hub) AIJoin(req JoinRequest) (Joined, error) {
	workspace := strings.TrimSpace(req.AdeWorkspace)
	// 参加のアクションも同じ数で断る。常駐は、ほかの参加者を変える前に断る
	if utf8.RuneCountInString(workspace) > aiwire.AdeWorkspaceMax {
		return Joined{Reason: "bad-args", Detail: fmt.Sprintf("adeWorkspace must have at most %d characters", aiwire.AdeWorkspaceMax)}, nil
	}
	ids, err := h.engine.JoinActions()
	if err != nil {
		return Joined{}, err
	}
	if ids == nil {
		return Joined{Reason: "no-join", Detail: "no action is set up for joining"}, nil
	}
	h.joinMu.Lock()
	defer h.joinMu.Unlock()
	records, err := h.records()
	if err != nil {
		return Joined{}, err
	}
	left := false // セッションの終わった参加者を退室させた（要求中の参加者を消したときも）
	// 呼び出しの参加者が決まっていて、その参加者が受け入れ済みなら、その参加者のまま答える。決まっていなくても、同じ link の参加者があれば同じ。要求中なら断る
	for _, s := range records {
		if (req.Participant != "" && s.ID == req.Participant && s.sitting()) || (req.Link != "" && s.Link == req.Link) {
			if s.State == stateRequested {
				waiting, err := h.dropIfEnded(s)
				if err != nil || waiting {
					return alreadyRequested(s), err
				}
				left = true
				continue
			}
			h.noteSession(s.ID, req.SessionID)
			h.noteJoinHost(s.ID, req)
			if err := h.rejoinAsked(ids.Rejoin, s.ID, req); err != nil {
				return Joined{}, err
			}
			return Joined{OK: true, Participant: s.ID}, h.settleNotes()
		}
	}
	continuing := false // 頼まれた名前のワークルームに、生きていない参加者がいる（利用者が画面で引き継ぐかを選ぶ。同じセッション名でも「参加済み」にしない）
	roomID := ""        // 頼まれた名前のワークルームの id（無ければ空）
	occupant := ""      // 頼まれた名前のワークルームにいる、生きていない参加者の id
	if req.Workroom != "" {
		rooms, err := h.workrooms()
		if err != nil {
			return Joined{}, err
		}
		for _, room := range rooms {
			if room.Name != req.Workroom {
				continue
			}
			roomID = room.ID
			for _, s := range records {
				if s.State != stateJoined || s.Workroom != room.ID {
					continue
				}
				// 居座っている参加者が名乗った、セッションと同じだけ生きるプロセスが居なくなっていれば、そのセッションは終わっている。
				// 退室させずに生きていない参加者と同じに扱い、引き継ぐか新しく始めるかを利用者が画面で選ぶ（引き継げば、待たせていた物が移る。leavers.go）
				alive, err := h.alive(s.ID, time.Now())
				if err != nil {
					return Joined{}, err
				}
				h.recheckWakes() // 会話が終わったと今見たなら、鳥にもすぐ出す
				if alive {
					return Joined{Reason: "workroom-in-use", Detail: "workroom " + req.Workroom + " already has a participant who is alive (a person or AI joined it recently); do not ask again, tell the user in the chat. A participant who keeps its participant id continues without joining again"}, nil
				}
				continuing = true
				occupant = s.ID
			}
		}
	}
	// 退室のアクションは参加者の表（とほかのレコード）を変えたので、読み直す（退室した参加者を「参加済み」と答えない）
	if left {
		if records, err = h.records(); err != nil {
			return Joined{}, err
		}
	}
	// 開発用: 前もって承認した入り直しの link で、そのワークルームの続きを頼んだら、画面を通さずに受け入れる（rejoin_pass.go）
	if done, ok, err := h.joinByPass(req, ids, roomID, occupant); ok || err != nil {
		return done, err
	}
	wanted := req.Workroom // 続きを頼むワークルームの名前（書いていなければ、同じセッション名の、会話の終わった参加者のワークルームのときもある）
	if !continuing && req.Participant == "" && req.SessionName != "" {
		for _, s := range records {
			if !s.sitting() || s.AI != req.AI || s.Env != req.Env || s.SessionName != req.SessionName {
				continue
			}
			if s.State != stateRequested {
				// 同じセッション名の参加者の会話が終わっていれば（チャットスレッドが分からない AI のプログラムで、会話を切り替えて join し直したときなど）、
				// 退室させずに、名前を書いていない頼みを、その参加者のワークルームの続きの要求にする（利用者が画面で引き継ぐか新しく始めるかを選ぶ）。
				// 「参加済み」と答えると、頼んだ会話は参加の id を受け取れず、前の参加者も使えないまま止まる
				if h.wakeState(s.ID) == engine.WakeEnded {
					h.recheckWakes()
					if req.Workroom != "" {
						continue // 名前を書いた頼みは、書いた名前のまま
					}
					rooms, err := h.workrooms()
					if err != nil {
						return Joined{}, err
					}
					wanted = roomName(rooms, s.Workroom)
					continue
				}
				return alreadyJoined(s), nil
			}
			if waiting, err := h.dropIfEnded(s); err != nil || waiting {
				return alreadyRequested(s), err
			}
		}
	}
	made, err := h.performAs(ids.Participant, req.requestArgs(workspace, wanted))
	if err != nil || !made.OK {
		return refused(made), err
	}
	var result struct {
		Participant string `json:"participant"`
	}
	if err := json.Unmarshal(made.Result, &result); err != nil {
		return Joined{}, err
	}
	h.noteSession(result.Participant, req.SessionID)
	h.noteJoinHost(result.Participant, req)
	return Joined{OK: true, Participant: result.Participant}, h.settleNotes()
}

// dropIfEnded は、要求中の参加者 s のセッションが終わっていれば、知らせずに消す（セッションが終わったときに行うアクションで）。waiting は、消さずに答えを待っているか
func (h *Hub) dropIfEnded(s participantRecord) (waiting bool, err error) {
	if !h.sessionEnded(s.ID) {
		return true, nil
	}
	return false, h.leaveEnded(s.ID)
}

func alreadyRequested(s participantRecord) Joined {
	return Joined{Reason: "already-requested", Detail: "your request to join (participant " + s.ID + ") is waiting for the user's answer on the matomezu screen; do not ask again, ask the user to answer it"}
}

func alreadyJoined(s participantRecord) Joined {
	return Joined{Reason: "already-participating", Detail: "participant " + s.ID + " is already " + s.State + " (use it as it is)"}
}

func refused(p Performed) Joined {
	return Joined{Reason: p.Reason, Detail: p.Detail}
}

// performAs は AI としてアクション action を行う
func (h *Hub) performAs(action string, args map[string]any) (Performed, error) {
	b, err := json.Marshal(args)
	if err != nil {
		return Performed{}, err
	}
	p := performOne(action, b, nil)
	p.By = "ai"
	return h.Perform(p)
}

func (o Options) aiJoin(w http.ResponseWriter, r *http.Request) {
	var req JoinRequest
	if !readJSON(w, r, &req) {
		return
	}
	req.Participant = participantOf(r)
	req.Host = r.Header.Get(aiwire.HostHeader)
	req.HostSpace = r.Header.Get(aiwire.HostSpaceHeader)
	req.HostSession = r.Header.Get(aiwire.HostSessionHeader)
	req.SessionPid = r.Header.Get(aiwire.SessionPidHeader)
	req.SessionPidSpace = r.Header.Get(aiwire.SessionPidSpaceHeader)
	done, err := o.Hub.AIJoin(req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, done)
}
