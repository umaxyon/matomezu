package engine

import (
	"encoding/json"
	"time"
)

// JoinActions は、AI が参加を頼むときに行うアクションの id（参加者を作る Participant）と、要求をキャンセルとして終えるアクションの id（Cancel。無ければ空）
type JoinActions struct {
	Model       string `json:"model,omitempty"` // 参加後に届いたモデル名を記録する
	Participant string `json:"participant"`
	Rejoin      string `json:"rejoin,omitempty"` // 受け入れ済みの参加者が参加を頼み直したときに、その参加者のレコードに行う（無ければ空）
	Accept      string `json:"accept,omitempty"` // 開発用の再参加の承認で、作った参加者をワークルームに受け入れる（無ければ空）
	Cancel      string `json:"cancel,omitempty"`
}

// JoinActions は、AI が参加を頼むときに行うアクション。アクションの定義が役を名乗る（Go はアクションの id を知らない）
func (e *Engine) JoinActions() (ids *JoinActions, err error) {
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.join()), &ids)
	return ids, err
}

// JoinArgNames は、常駐が参加のアクションに渡す引数の名前（core の物）
type JoinArgNames struct {
	Join   []string `json:"join"`   // 参加者を作るアクションと頼み直しを書くアクションに渡す引数の名前
	Accept []string `json:"accept"` // 開発用の再参加の承認で、受け入れのアクションに渡す引数の名前
}

// JoinArgNamesForTest は、常駐が参加のアクションに渡す引数の名前（常駐のテストが、Go が渡す名前と比べる）
func (e *Engine) JoinArgNamesForTest() (names JoinArgNames, err error) {
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.joinArgNames()), &names)
	return names, err
}

// EndActions は、参加者のセッションが終わったときに常駐が行うアクションの id（参加者を外す Leave）
type EndActions struct {
	Leave string `json:"leave"`
}

// EndActions は、参加者のセッションが終わったときに常駐が行うアクション。アクションの定義が役を名乗る（Go はアクションの id を知らない）。無ければ nil
func (e *Engine) EndActions() (ids *EndActions, err error) {
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.end()), &ids)
	return ids, err
}

// JoinedText は、参加を利用者に伝える文（利用者の設定 settings の言語。選んでいなければ userLang: 利用者の窓の今の言語。空なら英語）
func (e *Engine) JoinedText(settings json.RawMessage, userLang, workroom string) (text string, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	return e.joinedMsg(string(settings), userLang, workroom), nil
}

// OpenChoice は、AI のプログラムの画面に部品が matomezu を開くボタンを出すか（利用者の設定 settings）と、ボタンと知らせの字（言語は JoinedText と同じ。設定も userLang も無ければ、字は無し）
func (e *Engine) OpenChoice(settings json.RawMessage, userLang string) (show bool, words map[string]string, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	var got struct {
		Show  bool              `json:"show"`
		Words map[string]string `json:"words"`
	}
	err = json.Unmarshal([]byte(e.openChoice(string(settings), userLang)), &got)
	return got.Show, got.Words, err
}

// ParticipantAlive は、参加者が時点 now で生きているか（最後に呼ばれた時刻 calledAt は RFC 3339 の文字。空なら呼ばれていない。
// wake は、起こす知らせを渡せる matomezu watch がつながっているか（WakeReaches・WakeNone・WakeLost・WakeEnded）。利用者の設定 settings の参加の有効時間で決まる）
func (e *Engine) ParticipantAlive(settings json.RawMessage, calledAt, wake string, now time.Time) (alive bool, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	return e.alive(string(settings), calledAt, wake, float64(now.UnixMilli())), nil
}

// ParticipantLapsesAt は、最後に呼ばれた時刻 calledAt から参加の有効時間が過ぎる時点（呼ばれていないか読めない時刻なら ok が false）
func (e *Engine) ParticipantLapsesAt(settings json.RawMessage, calledAt string) (at time.Time, ok bool, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	ms := e.lapsesAt(string(settings), calledAt)
	if ms <= 0 {
		return time.Time{}, false, nil
	}
	return time.UnixMilli(int64(ms)), true, nil
}

// 起こす知らせを渡せる matomezu watch がつながっているか（core/settings.ts の WAKE_REACH）。lost と ended は、時刻を見ずに生きていない
const (
	WakeReaches = "reaches"
	WakeNone    = "none"
	WakeLost    = "lost"  // つながっていた通り道が切れて、戻らないまま猶予が過ぎた（そのあと呼ばれていない）
	WakeEnded   = "ended" // セッションと同じだけ生きると名乗ったプロセスが終わった（会話が終わった。もう戻らない）
)

// WorkTitles は同じ作業を、ADE と AI の会話の一覧でそれぞれ見分けるための名前。
type WorkTitles struct {
	Workspace string
	Session   string
}

// TitlesForWork は、同じ時点の作業から両方の名前を作る。利用者の設定 settings が書き換えを止めていれば、書かない（ok が false）。
// 言語は設定の言語で、選んでいなければ userLang（利用者の窓の今の言語。空なら英語）。
// ワークルームの作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) TitlesForWork(settings json.RawMessage, userLang, workroom, name string, src Source) (titles WorkTitles, ok bool, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	var got struct {
		Kind         string  `json:"kind"`
		Title        string  `json:"title"`
		SessionTitle *string `json:"sessionTitle"`
	}
	if err := json.Unmarshal([]byte(e.workTitle(string(settings), userLang, workroom, name)), &got); err != nil {
		return WorkTitles{}, false, err
	}
	if got.SessionTitle == nil {
		got.SessionTitle = &got.Title
	}
	return WorkTitles{Workspace: got.Title, Session: *got.SessionTitle}, got.Kind == "title", nil
}

// LeftTitle は、利用者の設定 settings で、ワークルームの名前 name から外れたセッションに書く名前（言語は WorkTitle と同じ）。ok が false なら、利用者の設定が書くのを止めている
func (e *Engine) LeftTitle(settings json.RawMessage, userLang, name string, rename *bool) (title string, ok bool, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("null")
	}
	defer e.lock(&err)()
	var got struct {
		Kind  string `json:"kind"`
		Title string `json:"title"`
	}
	room, err := json.Marshal(struct {
		Name   string `json:"name"`
		Rename *bool  `json:"sessionRename,omitempty"`
	}{name, rename})
	if err != nil {
		return "", false, err
	}
	if err := json.Unmarshal([]byte(e.leftTitle(string(settings), userLang, string(room))), &got); err != nil {
		return "", false, err
	}
	return got.Title, got.Kind == "title", nil
}

// WorkroomActivities は、ワークルームの id の並び workrooms それぞれの作業の様子（working・idle・unknown）。作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WorkroomActivities(workrooms []string, src Source) (out map[string]string, err error) {
	b, err := json.Marshal(append([]string{}, workrooms...))
	if err != nil {
		return nil, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	err = json.Unmarshal([]byte(e.activities(string(b))), &out)
	return out, err
}

// StallFacts は、停滞を決めるのに常駐だけが知る、参加者 1 人の様子（base の stall.ts の StallFacts）。時刻は RFC 3339 の文字（無ければ空）
type StallFacts struct {
	CalledAt         string   `json:"calledAt,omitempty"`
	Alive            bool     `json:"alive"`
	AskingPermission bool     `json:"askingPermission"`
	ToolDenialID     string   `json:"toolDenialId,omitempty"` // 自動の判定に断られて止まっている、その断りの id
	TalkedOn         *WorkKey `json:"talkedOn,omitempty"`
	TurnStartedAt    string   `json:"turnStartedAt,omitempty"`
}

// WorkroomStall は、ワークルーム workroom の参加者が時点 now に停滞しているか（停滞なら、AI に知らせるか told と、その AI に送る文 notice と、文を書いたプラグイン plugin。AI に届く行の出どころに出す）。
// 停滞していても知らせないとき（続行催促が止められている）は told が false で、停滞の印だけを出す。作業はレコードから決まるので、レコードを引く口 src を渡す
// resting のプラグインの種類には聞かない
func (e *Engine) WorkroomStall(workroom string, facts StallFacts, now time.Time, resting []string, src Source) (stalled, told bool, notice, plugin string, err error) {
	b, err := json.Marshal(facts)
	if err != nil {
		return false, false, "", "", err
	}
	r, err := restingJSON(resting)
	if err != nil {
		return false, false, "", "", err
	}
	defer e.lockTimed(&err)()
	e.source = src
	defer func() { e.source = nil }()
	var got struct {
		Stalled bool    `json:"stalled"`
		Notice  *string `json:"notice"`
		Plugin  string  `json:"plugin"`
	}
	if err := json.Unmarshal([]byte(e.stall(workroom, string(b), float64(now.UnixMilli()), r)), &got); err != nil {
		return false, false, "", "", err
	}
	if got.Notice == nil {
		return got.Stalled, false, "", got.Plugin, nil
	}
	return got.Stalled, true, *got.Notice, got.Plugin, nil
}

// HostPerform は、常駐が利用者として行う 1 つ: アクション Action を、引数 Args で（Record は宛先のレコード。無ければ空）
type HostPerform struct {
	Action string          `json:"action"`
	Args   json.RawMessage `json:"args"`
	Record string          `json:"record,omitempty"`
}

// WaitNudgeRoom は、待ち催促を確かめる、参加者の居るワークルーム 1 つと、その参加者の常駐だけが知る様子
type WaitNudgeRoom struct {
	Workroom string     `json:"workroom"`
	Facts    StallFacts `json:"facts"`
}

// WaitNudges は、時点 now に待ち催促で常駐が利用者として行う物（AI待機対象に全部答えた待ち催促の郵便に答えたと記す物と、参加者の居るワークルーム rooms ごとに催促する物。
// 決めるのは base の stall.ts、アクションは定義が役 runsWhenAIWaitsLong で名乗る）。
// 作業と郵便はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WaitNudges(rooms []WaitNudgeRoom, now time.Time, src Source) (out []HostPerform, err error) {
	r, err := json.Marshal(rooms)
	if err != nil {
		return nil, err
	}
	defer e.lockTimed(&err)()
	e.source = src
	defer func() { e.source = nil }()
	err = json.Unmarshal([]byte(e.waitNudges(string(r), float64(now.UnixMilli()))), &out)
	return out, err
}

// BranchFacts は、AI のフックがターンの終わりに読んだ、AI のプログラムが動くディレクトリの git のブランチ（base の stall.ts の BranchFacts）
type BranchFacts struct {
	Branch string `json:"branch"` // ブランチの名前
	Only   int    `json:"only"`   // ほかのローカルのブランチにもリモートの参照にも無い、そのブランチのコミットの数
}

// WorkroomMergeNudge は、ターンを終えたワークルーム workroom の参加者にマージを催促するか（催促するなら、その AI に送る文 notice と、文を書いたプラグイン plugin と、催促した作業のレコード work）。
// 作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WorkroomMergeNudge(workroom string, facts StallFacts, branch BranchFacts, src Source) (nudge bool, notice, plugin string, work *WorkKey, err error) {
	f, err := json.Marshal(facts)
	if err != nil {
		return false, "", "", nil, err
	}
	b, err := json.Marshal(branch)
	if err != nil {
		return false, "", "", nil, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	var got struct {
		Nudge  bool     `json:"nudge"`
		Notice string   `json:"notice"`
		Plugin string   `json:"plugin"`
		Work   *WorkKey `json:"work"`
	}
	if err := json.Unmarshal([]byte(e.mergeNudge(workroom, string(f), string(b))), &got); err != nil {
		return false, "", "", nil, err
	}
	return got.Nudge, got.Notice, got.Plugin, got.Work, nil
}

// WorktreeSide は、worktree 重複通知の組の片方（base の stall.ts の WorktreeSide）: ワークルームの id と名前、ほかのホストの参加者ならそのホストエイリアス、フックが読んだブランチ
type WorktreeSide struct {
	Workroom string `json:"workroom"`
	Name     string `json:"name"`
	Host     string `json:"host,omitempty"`
	Branch   string `json:"branch,omitempty"`
}

// WorktreeNotices は、worktree 重複通知の、それぞれへ送る文（送らない側は空）と、文を書いたプラグイン Plugin。
// 編集したのがサブエージェントなら、Editor はそのサブエージェントに、Conversation は親の会話に送る
type WorktreeNotices struct {
	Plugin       string `json:"plugin"`
	Editor       string `json:"editor"`
	Conversation string `json:"conversation"`
	Other        string `json:"other"`
}

// WorktreeNudge は、ワークルームの参加者 editor が、参加者 other の居る worktree を編集したときに送る文。
// 作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WorktreeNudge(editor, other WorktreeSide, src Source) (got WorktreeNotices, err error) {
	a, err := json.Marshal(editor)
	if err != nil {
		return got, err
	}
	b, err := json.Marshal(other)
	if err != nil {
		return got, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	err = json.Unmarshal([]byte(e.worktreeNudge(string(a), string(b))), &got)
	return got, err
}

// WorkroomGoOnNudge は、ターンを終えようとするワークルーム workroom の参加者に、今の作業を続けるよう促すか（促すなら、その AI に渡す文 notice と、
// 文を書いたプラグイン plugin と、促した作業のレコード work）。作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WorkroomGoOnNudge(workroom string, facts StallFacts, src Source) (nudge bool, notice, plugin string, work *WorkKey, err error) {
	f, err := json.Marshal(facts)
	if err != nil {
		return false, "", "", nil, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	var got struct {
		Nudge  bool     `json:"nudge"`
		Notice string   `json:"notice"`
		Plugin string   `json:"plugin"`
		Work   *WorkKey `json:"work"`
	}
	if err := json.Unmarshal([]byte(e.goOnNudge(workroom, string(f))), &got); err != nil {
		return false, "", "", nil, err
	}
	return got.Nudge, got.Notice, got.Plugin, got.Work, nil
}

// WorkroomShowRefusal は、ワークルーム workroom の AI の show を、プラグインが断るか（断るなら AI に渡す文 detail と答えたプラグイン plugin。断らなければどちらも空）。
// 断るかはレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WorkroomShowRefusal(workroom string, src Source) (detail, plugin string, err error) {
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	got := e.showRefusal(workroom)
	if got == "" {
		return "", "", nil
	}
	var refusal struct {
		Detail string `json:"detail"`
		Plugin string `json:"plugin"`
	}
	if err := json.Unmarshal([]byte(got), &refusal); err != nil {
		return "", "", err
	}
	return refusal.Detail, refusal.Plugin, nil
}

// WorkroomWorkKey は、ワークルーム workroom の作業のレコード（作業中でなければ nil）。作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) WorkroomWorkKey(workroom string, src Source) (key *WorkKey, err error) {
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	raw := e.workKey(workroom)
	if raw == "" {
		return nil, nil
	}
	key = &WorkKey{}
	err = json.Unmarshal([]byte(raw), key)
	return key, err
}

// MyWorkdesk は、AI のワークルームの作業机（base の myWorkdeskIn）: ワークルームのフォルダの id（無ければ空）、ワーカーブックの id（まだ無ければ空）、
// ワーカーブックが作業のブックなら、ワークルーム自身のブックの id（ほかは空）、管理者のワークルームなら管理者のブックの id（ほかは空）、作業中なら取り組んでいる作業のレコード（空きなら nil）、参加の文に足す英語の文
type MyWorkdesk struct {
	Workrooms string  `json:"workrooms"`
	Book      string  `json:"book"`
	Own       string  `json:"own"`
	Admin     string  `json:"admin"`
	Work      *MyWork `json:"work"`
	ForAI     string  `json:"forAi"`
}

// MyWork は、作業机が答える、取り組んでいる作業のレコード: 種類 Kind（read_records の kind）と ID と、AI に呼ぶ名前 Title
type MyWork struct {
	Kind  string `json:"kind"`
	ID    string `json:"id"`
	Title string `json:"title"`
}

// MyWorkdesk は、ワークルーム workroom の作業机。folders は書庫のフォルダの行の全部。作業はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) MyWorkdesk(workroom string, folders []json.RawMessage, src Source) (out MyWorkdesk, err error) {
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return out, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	err = json.Unmarshal([]byte(e.myWorkdesk(workroom, string(f))), &out)
	return out, err
}

// JoinedBriefing は、ワークルーム workroom の AI に、参加を伝える文に続けて渡す英語の文（base の joinedBriefingIn。ワークルーム自身のワーカーブックのノートなど。無ければ空）。
// folders は書庫のフォルダの行の全部、budget はこの文に使える字数（収まるよう、一覧から、足りなければ長いページの中身から落とす）。part は組む所（BriefingAll か BriefingRole）。
// レコードを引く口 src と、書庫のブック（組んだ物）を引く口 bookOf を渡す
func (e *Engine) JoinedBriefing(settings json.RawMessage, workroom string, folders []json.RawMessage, budget int, part BriefingPart, src Source, bookOf func(string) (json.RawMessage, bool)) (text string, err error) {
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return "", err
	}
	defer e.lock(&err)()
	e.source = src
	e.bookOf = bookOf
	defer func() { e.source = nil; e.bookOf = nil }()
	return e.briefing(string(settings), workroom, string(f), budget, string(part)), nil
}

// BriefingPart は、参加の文のどこまでを組むか（base の BriefingPart）
type BriefingPart string

const (
	BriefingAll  BriefingPart = "all"  // 全部
	BriefingRole BriefingPart = "role" // ワークルームの役で変わる部分だけ（常駐メッセージの Briefing に続ける物）
	BriefingWork BriefingPart = "work" // 今の作業の行だけ（常駐メッセージの Briefing に続ける物）
)

// Handoff は、ワークルームの AI が、前の作業の事とノートを書いて会話を空にする頼み（base の handoffDueIn）
type Handoff struct {
	Text   string  `json:"text"`   // AI に渡す英語の文
	Plugin string  `json:"plugin"` // 文を書いたプラグイン（AI に届く行に出どころとして出す）
	Target WorkKey `json:"target"` // 前の作業のレコード（同じ作業への頼みかを見分ける）
}

// WorkKey は、作業のレコード（種類と id）
type WorkKey struct {
	Subject string `json:"subject"`
	ID      string `json:"id"`
}

// HandoffDue は、ワークルーム workroom の AI が、前の作業の事とノートを書いて会話を空にする頼み（引継ぎ対象チケットが無い・そのレコードが無ければ false）。
// 引継ぎ対象チケットはレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) HandoffDue(workroom string, src Source) (due Handoff, ok bool, err error) {
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	out := e.handoffDue(workroom)
	if out == "" {
		return Handoff{}, false, nil
	}
	if err := json.Unmarshal([]byte(out), &due); err != nil {
		return Handoff{}, false, err
	}
	return due, true, nil
}

// IsChosenAdminWorkroom は、ワークルーム（id）が、このホストの利用者が選んだ管理者のワークルームか（管理者の印が指し、利用者が王冠で選んだ物。受け入れで自動に付いた印は数えない）。同じホストの管理者の AI 間メッセージに、利用者の頼みの印を付けるかを決める。
// 管理者の印はレコードから決まるので、レコードを引く口 src を渡す
func (e *Engine) IsChosenAdminWorkroom(workroom string, src Source) (chosen bool, err error) {
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	return e.isChosenAdmin(workroom), nil
}

// NoticeInstruction は、プラグインが通知の本文と分けて添える文と、収まらないときに全文を読む案内
type NoticeInstruction struct {
	Plugin string `json:"plugin"`
	Text   string `json:"text"`
	Short  string `json:"short"`
}

// NoticeInstructions は、送り先のワークルーム・プログラム・現在のモデルに合わせた指示を引く
func (e *Engine) NoticeInstructions(event, room, ai, model string, src Source) (out []NoticeInstruction, err error) {
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	err = json.Unmarshal([]byte(e.instructions(event, room, ai, model)), &out)
	return out, err
}
