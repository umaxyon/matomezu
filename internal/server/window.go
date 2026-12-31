package server

// 窓とのつながり: 窓をつなぐ・外す、窓が知らせる見え方、窓への知らせ、ブックを出す（Show）

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"time"

	"github.com/umaxyon/matomezu/internal/storage"
)

// 窓へ知らせを貯めておける数。超えた窓は切る（つなぎ直して読み直す）
const clientBuffer = 256

type event struct {
	name string
	data []byte
}

// conn は画面とのつながり 1 本: 知らせの通り道と、中身を持つステージエントリ（hold.go）。つないだブラウザの画面 cookie の鍵のハッシュ owner を持ち、
// 窓の id を名指す頼みは、同じ鍵のブラウザからだけ受ける（ownsClient）
type conn struct {
	id    string
	ch    chan event
	owner string
	// その窓が中身を持つステージエントリ（ブックと、ブックの外のページ・バインダの id。POST /api/hold。hold.go）。つないだときは空（何も中身を持たない）
	holding map[string]bool
	// その窓が中身を持つレコード（POST /api/hold。record_hold.go）
	holdingRecords map[recordKey]bool
}

// client は窓: つながりに、見ているもの・フォーカス・編集ロックなど、AI の view・show や窓の数に関わる物を足した物
type client struct {
	*conn
	pane        bool                // 内蔵ブラウザの窓か（許可の問いに答えられない）
	view        json.RawMessage     // 窓が知らせた、見ているもの（POST /api/view。まだ知らせが無ければ nil）
	focused     int64               // 最後にフォーカスされた順（大きいほど新しい。つないだときも 1 つ進める）
	viewSeq     int64               // 受けた見ているものの番号（窓が知らせるたびに増やす。古い番号の知らせは捨てる）
	lang        string              // 窓が知らせた今の言語（POST /api/view。まだ知らせが無ければ空）
	held        []string            // いまその窓のブックスクリーンが開いているステージエントリ（ブックと、ブックの外のページの id。ページとフォルダの id は状態の中で重ならないので、id だけで持つ。隠れている物も含む。trash.go。AI はゴミ箱に入れられない）
	editLocks   map[string][]string // 利用者がその窓で直している物（ページかブックの id → その中の物の id の並び。editlock.go）
	recordLocks map[string][]string // 利用者がその窓で直しているレコード（対象の種類の id → レコードの id の並び。editlock.go）
	// 利用者がその窓で直しているレコードのアノテーション（対象の種類の id → レコードの id → アノテーションの id の並び。editlock.go）
	recordNoteLocks map[string]map[string][]string
	tending         []string            // その窓が進めているレコードの id（tending.go）
	bookNoteLocks   map[string][]string // 利用者がその窓で直しているブックのアノテーション（ブックかブックの外のバインダの id → アノテーションの id の並び。editlock.go）
}

// Join は、画面 cookie の鍵のハッシュが owner のブラウザの窓をつなぎ、知らせの通り道を返す。最初の知らせは hello
func (h *Hub) Join(owner string) *client { return h.join(owner, false) }

// JoinPane は、内蔵ブラウザの窓をつなぐ。Join と同じ窓に数えるが、許可の問いに答えられる窓には数えない（noAnsweringWindow）
func (h *Hub) JoinPane(owner string) *client { return h.join(owner, true) }

func (h *Hub) join(owner string, pane bool) *client {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next++
	h.ticks++
	c := &client{conn: &conn{id: fmt.Sprintf("c%d", h.next), ch: make(chan event, clientBuffer), owner: owner, holding: map[string]bool{}}, focused: h.ticks, pane: pane}
	again := len(h.clients) == 0 && h.refusedNoWindow
	if again {
		// 窓が無いので断った封筒を、送ったホストがすぐ送り直せるように、つながりを確かめ直す（相手は hello を受けて送り直す。held_message.go）
		h.refusedNoWindow = false
		go h.checkPeersAgain()
	}
	h.clients[c.id] = c
	h.conns[c.id] = c.conn
	fmt.Fprintln(os.Stderr, stamp(), "window", c.id, "joined")
	if again {
		h.heldLog("a window is open; checking the paired hosts again, so that they send what this host refused")
	}
	h.hello(c.conn, CookieRoleUser)
	// あるときだけ送る（窓は hello を受けたら持っている承認待ちを空にするので、常駐を起動し直したあとも前の承認待ちは残らない。host-client/host-state.ts）
	if len(h.pending) > 0 {
		h.send(c.conn, "pending-messages", h.pendingListHeld())
	}
	if asks := h.permissionAsksLocked(); len(asks) > 0 {
		h.send(c.conn, "permission-asks", asks)
	}
	if denials := h.toolDenialsLocked(); len(denials) > 0 {
		h.send(c.conn, "tool-denials", denials)
	}
	return c
}

// visitorWindowsMax は、1 つのブラウザ（画面 cookie の鍵）が同時に開けるビジターの窓の数
const visitorWindowsMax = 20

// JoinVisitor は、画面 cookie の鍵のハッシュが owner のビジターの窓をつなぎ、知らせの通り道を返す。最初の知らせは hello。
// 同じ鍵のビジターの窓がもう visitorWindowsMax つながっていれば、つながずに nil を返す（前からの窓は切らない。切ると、つなぎ直して互いに切り合う）。
// ビジターの窓は窓に数えない: AI の view・show の先にも、窓が無い間の断りの数にもならず、承認待ちの AI 間メッセージも届かない
func (h *Hub) JoinVisitor(owner string) *conn {
	h.mu.Lock()
	defer h.mu.Unlock()
	same := 0
	for id, c := range h.conns {
		if _, window := h.clients[id]; !window && c.owner == owner {
			same++
		}
	}
	if same >= visitorWindowsMax {
		return nil
	}
	h.next++
	c := &conn{id: fmt.Sprintf("c%d", h.next), ch: make(chan event, clientBuffer), owner: owner, holding: map[string]bool{}}
	h.conns[c.id] = c
	fmt.Fprintln(os.Stderr, stamp(), "visitor window", c.id, "joined")
	h.hello(c, CookieRoleVisitor)
	return c
}

// hello は、つないだばかりのつながり c に、窓の id と、つないだブラウザの画面 cookie の役 role と、常駐の版を知らせる（h.mu を持って呼ぶ）
func (h *Hub) hello(c *conn, role CookieRole) {
	hello := map[string]any{"client": c.id, "role": role}
	if h.build != nil {
		hello["build"] = h.build
	}
	h.send(c, "hello", hello)
}

// Leave はつながりを外す（窓が自分で閉じたか、つながりが切れた）。窓が加わる・外れる・切られるたびに、時刻と窓の id を常駐のログに書く
func (h *Hub) Leave(c *conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.conns[c.id]; ok {
		fmt.Fprintln(os.Stderr, stamp(), "window", c.id, "left")
		h.drop(c)
	}
}

// drop は窓を外す: 知らせの通り道を閉じ、その窓が知らせた warning も消す（h.mu を持って呼ぶ）
func (h *Hub) drop(c *conn) {
	couldAnswer := h.answeringWindowHeld()
	delete(h.conns, c.id)
	delete(h.clients, c.id)
	if len(h.clients) == 0 {
		h.windowsGoneAt = time.Now()
	}
	if couldAnswer && !h.answeringWindowHeld() {
		h.answeringGoneAt = time.Now()
	}
	// ビジターの窓が 1 つも無い間は変わりを見ていないので、渡した物の覚えを捨てる（あとで来た窓に、見せない所へ移った物の id を送らない）
	if len(h.conns) == len(h.clients) {
		clear(h.visitorHanded)
		clear(h.visitorHandedRecords)
	}
	if len(h.windowWarnings[c.id]) > 0 {
		defer h.tellDeveloperLogHeld()
	}
	delete(h.windowWarnings, c.id)
	delete(h.windowWarned, c.id)
	close(c.ch)
	h.tellTendedHeld()
}

// windowGrace は、つながっている窓が 0 になってから（起動してから）も、窓があるとみなす間。窓がリロードや常駐の起動し直しでつなぎ直すのを待つ
const windowGrace = 30 * time.Second

// noWindow は、つながっている窓が 1 つも無く、0 になってから windowGrace 過ぎたか（h.mu を持たずに呼ぶ）
func (h *Hub) noWindow(now time.Time) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients) == 0 && now.Sub(h.windowsGoneAt) >= windowGrace
}

// answeringWindowHeld は、許可の問いに答えられる窓（内蔵ブラウザの物でない窓）がつながっているか（h.mu を持って呼ぶ）
func (h *Hub) answeringWindowHeld() bool {
	for _, c := range h.clients {
		if !c.pane {
			return true
		}
	}
	return false
}

// usualWindow は、このマシンの通常のブラウザの窓がつながっているか（ほかのマシンの窓はビジターで、窓に数えない。h.mu を持たずに呼ぶ）
func (h *Hub) usualWindow() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.answeringWindowHeld()
}

// noAnsweringWindow は、許可の問いに答えられる窓が 1 つも無く、無くなってから windowGrace 過ぎたか（h.mu を持たずに呼ぶ）
func (h *Hub) noAnsweringWindow(now time.Time) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return !h.answeringWindowHeld() && now.Sub(h.answeringGoneAt) >= windowGrace
}

// SetView は、窓が見ているものと、利用者が直している物 locks と、どこかのブックスクリーンに開いているステージエントリ opened と、窓の今の言語 lang（空なら覚えない）を覚える
// （seq が受けたものより古ければ覚えない）。focused なら、その窓がいちばん新しくフォーカスされた窓になる
func (h *Hub) SetView(clientID string, view json.RawMessage, locks Locks, opened []string, lang string, focused bool, seq int64) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	c, ok := h.clients[clientID]
	if !ok {
		return false
	}
	// 知らせは届く順が入れ替わることがあるので、受けたものより古い番号の見ているものは捨てる（番号 0 は比べない）
	stale := seq > 0 && seq <= c.viewSeq
	if seq > c.viewSeq {
		c.viewSeq = seq
	}
	if !stale {
		c.editLocks = locks.Edit
		c.recordLocks = locks.Records
		c.recordNoteLocks = locks.RecordAnnotations
		c.bookNoteLocks = locks.BookAnnotations
		c.tending = locks.Tending
		h.tellTendedHeld()
		c.held = opened
		if lang != "" {
			c.lang = lang
			h.lastLang = lang
		}
	}
	if len(view) > 0 && !stale {
		c.view = view
		close(h.viewed)
		h.viewed = make(chan struct{})
	}
	if focused {
		h.ticks++
		c.focused = h.ticks
	}
	return true
}

// View は、最後にフォーカスされた窓が見ているもの（つながっている窓が無い・まだ知らせが無ければ nil）
func (h *Hub) View() json.RawMessage {
	h.mu.Lock()
	defer h.mu.Unlock()
	if c := h.window(); c != nil {
		return c.view
	}
	return nil
}

// ownsClient は、窓の id client を名指す頼みを、画面 cookie の鍵のハッシュが owner のブラウザから受けてよいか（知らない id は true。断るのは、ほかのブラウザのつながりの id のとき）
func (h *Hub) ownsClient(client, owner string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	c, ok := h.conns[client]
	return !ok || c.owner == owner
}

// UserLang は、利用者の今の言語: 最後にフォーカスされた窓の言語。窓が無いか知らせていなければ、最後に知らせた窓の言語（どれも無ければ空）。
// 裏窓の言語と、言語を設定していないときの AI のアクションの言語にする
func (h *Hub) UserLang() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.userLangHeld()
}

// userLangHeld は UserLang（h.mu を持って呼ぶ）
func (h *Hub) userLangHeld() string {
	if c := h.window(); c != nil && c.lang != "" {
		return c.lang
	}
	return h.lastLang
}

// window は、見ているものを知らせた窓のうち、最後にフォーカスされたもの（無ければ nil。h.mu を持って呼ぶ）
func (h *Hub) window() *client {
	var last *client
	for _, c := range h.clients {
		if c.view != nil && (last == nil || c.focused > last.focused) {
			last = c
		}
	}
	return last
}

// WaitWindow は、見ているものを知らせた窓ができるまで d だけ待ち、できたか返す
func (h *Hub) WaitWindow(d time.Duration) bool {
	deadline := time.After(d)
	for {
		h.mu.Lock()
		ok, viewed := h.window() != nil, h.viewed
		h.mu.Unlock()
		if ok {
			return true
		}
		select {
		case <-viewed:
		case <-deadline:
			return false
		}
	}
}

// WaitLatest は、最後にフォーカスされた窓がまだ見ているものを知らせていなければ（開いた直後など）、知らせるまで待つ。
// 知らせが来たら起きる（くり返し見に行かない）。d は上限で、過ぎたら待たずに戻る（そのときは知らせた窓のうち最後のものが選ばれる）
func (h *Hub) WaitLatest(d time.Duration) {
	deadline := time.After(d)
	for {
		h.mu.Lock()
		pending, viewed := h.latestPending(), h.viewed
		h.mu.Unlock()
		if !pending {
			return
		}
		select {
		case <-viewed:
		case <-deadline:
			return
		}
	}
}

// latestPending は、最後にフォーカスされた窓が、見ているものをまだ知らせていないか（h.mu を持って呼ぶ）
func (h *Hub) latestPending() bool {
	var last *client
	for _, c := range h.clients {
		if last == nil || c.focused > last.focused {
			last = c
		}
	}
	return last != nil && last.view == nil
}

// Show の頼み。Book は出すブック、Page は出すページ（Book が有り Page が空ならブックを開いたときのページ。Page だけなら、そのページを持っているブックをそのページで、
// どのブックにも入っていないページならブックの外のページを出す）。Stage は出すステージの id（空ならカレント）、Split なら、そのステージを分けて右にできたステージに出す
type Show struct {
	// Binder は、印刷プレビューの印刷範囲にする、ブックの中のバインダ（print-preview のときだけ。言わなければ、Page を言えばそのページ、言わなければブックの全部）
	Binder string `json:"binder,omitempty"`
	Book   string `json:"book,omitempty"`
	Page   string `json:"page,omitempty"`
	Stage  string `json:"stage,omitempty"`
	Split  bool   `json:"split,omitempty"`
	Mode   string `json:"mode,omitempty"` // print-preview なら印刷プレビューで出す（ブックだけ。画面がそのまま受ける）
}

// shownTo は、窓に知らせる、出す物: 確かめた頼みに、出す物の種類 To（book か、ブックの外のページの page か、ブックの外のバインダの binder）を添えた形。
// To が binder のときの Binder は、そのバインダの id（Page はその中の、出すページ）。To が book のときの Binder は、印刷範囲にするブックの中のバインダ
type shownTo struct {
	To string `json:"to"`
	Show
}

// Show で出せなかった理由
var (
	ErrNoBook         = errors.New("no-book")          // そのブックが無い（ブックもページも言わなかった）
	ErrNoPage         = errors.New("no-page")          // そのページが無い（言ったブックのページでない）
	ErrNoPrintPreview = errors.New("no-print-preview") // ブックの外のページ・バインダは印刷プレビューで出せない
	ErrNoBinder       = errors.New("no-binder")        // そのバインダが言ったブックに無い
	ErrBinderEdit     = errors.New("binder-edit")      // バインダを言ったが、印刷プレビューでない
	ErrNoWindow       = errors.New("no-window")        // 窓がつながっていない
	ErrNoStage        = errors.New("no-stage")         // 窓にそのステージが無い
	ErrNoSplit        = errors.New("no-split")         // 窓がもう分けられない
)

// shownOf は、頼み s の出す物を確かめて、窓に知らせる形にする（Page だけの頼みは、そのページを持っているブックか、ブックの外のバインダを添える。h.mu を持って呼ぶ）
func (h *Hub) shownOf(s Show) (shownTo, error) {
	to := shownTo{To: "book", Show: s}
	if s.Binder != "" {
		return h.binderShown(s)
	}
	if s.Book != "" {
		if !h.hasBook(s.Book) || h.outOfSight(s.Book) {
			return to, ErrNoBook
		}
		if s.Page != "" && h.bookShowingPage(s.Page) != s.Book {
			return to, ErrNoPage
		}
		return to, nil
	}
	if s.Page == "" {
		return to, ErrNoBook
	}
	if book := h.bookShowingPage(s.Page); book != "" {
		to.Book = book
		return to, nil
	}
	entry := h.entryNotInBook(s.Page)
	if entry == "" {
		return to, ErrNoPage
	}
	if s.Mode == "print-preview" {
		return to, ErrNoPrintPreview
	}
	to.To, to.Mode = "page", ""
	if entry != s.Page {
		to.To, to.Binder = "binder", entry
	}
	return to, nil
}

// binderShown は、ブックの中のバインダ s.Binder を印刷範囲にする頼み s を、窓に知らせる形にする（ブックを言わなければ、バインダを持つブック。h.mu を持って呼ぶ）
func (h *Hub) binderShown(s Show) (shownTo, error) {
	if s.Mode != "print-preview" {
		return shownTo{}, ErrBinderEdit
	}
	f, ok := h.folders[s.Binder]
	book := h.bookOfEntry(s.Binder)
	if !ok || f.role != storage.RoleBinder || book == "" || h.outOfSight(s.Binder) || (s.Book != "" && s.Book != book) {
		return shownTo{}, ErrNoBinder
	}
	if s.Page != "" && h.bookShowingPage(s.Page) != book {
		return shownTo{}, ErrNoPage
	}
	s.Book = book
	return shownTo{To: "book", Show: s}, nil
}

// Show は、最後にフォーカスされた窓に、ブックかブックの外のページを出すように知らせる。
// ステージと分けられるかは、その窓が知らせた見ているもの（stages・canSplit）で確かめる
func (h *Hub) Show(s Show) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	to, err := h.shownOf(s)
	if err != nil {
		return err
	}
	c := h.window()
	if c == nil {
		return ErrNoWindow
	}
	var v windowView
	_ = json.Unmarshal(c.view, &v)
	// 見えているブックスクリーンが無い窓は、後ろに隠れているブックスクリーンのステージに出す（出すとブックスクリーンがカレントスクリーンになる）。
	// ステージを名指せば、ほかにも見えているブックスクリーン（alsoShown）のステージにも出せる
	shown := v.screen
	if v.Hidden != nil {
		shown = *v.Hidden
	}
	if s.Stage != "" {
		found := false
		for _, sc := range append([]screen{shown}, v.AlsoShown...) {
			if slices.ContainsFunc(sc.Stages, func(st stageOfScreen) bool { return st.ID == s.Stage }) {
				shown, found = sc, true
				break
			}
		}
		if !found {
			return ErrNoStage
		}
	}
	if s.Split && !shown.CanSplit {
		return ErrNoSplit
	}
	h.send(c.conn, "show", to)
	return nil
}

// CloseAll は全部のつながりと、AI を起こす知らせの通り道を外す（常駐を止めるとき。知らせの通り道を閉じると、つながりが終わる）
func (h *Hub) CloseAll() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, c := range h.conns {
		h.drop(c)
	}
	for l := range h.wakeLines {
		h.closeWakesLocked(l)
	}
	h.endAllWaitsLocked()
}

// broadcast は全部の窓に知らせる（ビジターの窓には届かない。h.mu を持って呼ぶ）
func (h *Hub) broadcast(name string, v any) {
	for _, c := range h.clients {
		h.send(c.conn, name, v)
	}
}

// broadcastVisitors は、ビジターの窓に知らせる（v は、ビジターの窓に見せる物だけで組む。利用者の窓には broadcast。h.mu を持って呼ぶ）
func (h *Hub) broadcastVisitors(name string, v any) {
	for id, c := range h.conns {
		if _, window := h.clients[id]; !window {
			h.send(c, name, v)
		}
	}
}

// send は 1 つの窓に知らせる。貯まりきった窓は切る（h.mu を持って呼ぶ）
func (h *Hub) send(c *conn, name string, v any) {
	data, _ := json.Marshal(v)
	select {
	case c.ch <- event{name, data}:
	default:
		fmt.Fprintln(os.Stderr, stamp(), "window", c.id, "is cut off: too many events waiting")
		h.drop(c)
	}
}

// windowView は、窓が知らせた最近のブックスクリーンと、後ろに隠れた物、ほかに見えている物。show の行き先を確かめる
type windowView struct {
	screen
	Hidden    *screen  `json:"hidden"`
	AlsoShown []screen `json:"alsoShown"`
}

type screen struct {
	Stages   []stageOfScreen `json:"stages"`
	CanSplit bool            `json:"canSplit"`
}

type stageOfScreen struct {
	ID string `json:"id"`
}
