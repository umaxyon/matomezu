package server

import (
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// タブの鍵: AI の会話の中のブラウザ（内蔵ブラウザ）は AI も操作できるので、画面 cookie だけでは、利用者が押したのか AI が押したのかが分からない。
// そこで、AI の部品の知らせで「どの会話が開いたか」が分かるタブにだけ鍵を渡し、その会話の AI がツールを動かしていない間に、利用者が押した頼みだけを通す:
//   - 印: 部品が matomezu の番地を開く前に、番地に足す 1 度だけの物。印を付けたツールが終われば、使われていなくても消える
//   - 渡し状: 印で開いた文書に載せる 1 度だけの物。文書は自分で作った鍵を、これと引き換えに登録する（鍵は常駐の答えに載せない。AI は、内蔵ブラウザが受けた答えの中身を読めるため）
//   - 番号: 会話ごとに、ツールの始まりと終わりで替わる、当てられない値。文書は利用者が押した時の番号を頼みに添える。
//     AI が押した物は、画面が遅れて送っても番号が古いので通らない
// 終わりの知らせが来ないままターンが終わった・止められたツールは、残りの操作をあとから行うかもしれないので、終わりが来るか期限が切れるまで、新しい鍵も渡さない。
// 窓の中身を扱えるツール（JavaScript など）を AI が使うと、その会話の鍵は全部無効になる。鍵も印も常駐のメモリにだけ置き、起動し直すと消える

// paneMarkTTL は、印と渡し状が使える長さ（ツールの終わりの知らせが来ないときのため）
const paneMarkTTL = time.Minute

const (
	// paneRunMax は、1 つのツールに掛かると見る長さの上限
	paneRunMax = 5 * time.Minute
	// paneStopGrace は、終わりの知らせが来ないままターンが終わったツールを、見積もりが過ぎていても待つ長さ（許可を待っていた分は見積もりに入らない）
	paneStopGrace = 30 * time.Second
)

// PaneRefusal は、タブの鍵の要る頼みを断る理由（空なら通す）
type PaneRefusal string

const (
	// PaneNoKey は、鍵が無いか、無効になった
	PaneNoKey PaneRefusal = "no-tab-key"
	// PaneToolRunning は、その会話の AI がツールを動かしている
	PaneToolRunning PaneRefusal = "tool-running"
	// PaneOldInput は、押したあとに、その会話の AI がツールを動かした
	PaneOldInput PaneRefusal = "old-input"
)

// paneGrant は、印か渡し状が名指す会話と、印を付けたツールの呼び出しと、使える期限
type paneGrant struct {
	session string
	call    string
	expires time.Time
}

// paneRun は、動いているツールが窓の中身を扱えるかと、窓に字を入れうるかと、終わりの知らせが来なくても、もう終わっているはずの時刻
type paneRun struct {
 panel bool
	touches bool
	types   bool
	ends    time.Time
}

// paneSession は 1 つの会話の、AI のプログラムと、動いているツール（呼び出しの id で引く）と、終わりの知らせが来ないままターンが終わったツールと、
// 最後のターンの終わりよりあとに AI がツールを使ったかと、利用者が部品のボタンで開いている途中の様子（途中でなければ nil）と、今の番号と、番号が替わったら閉じる物
type paneSession struct {
	panel   *appPanel
	program aiProgram
	running map[string]paneRun
	left    map[string]paneRun
	used    bool
	button  *paneButton
	seq     string
	changed chan struct{}
}

// paneButton は、利用者が部品のボタンで matomezu を開いている途中の様子: 押す前に AI がツールを使っていたかと、押してから始まったツールの数と、終わりの知らせが来なくても終わったと見る時刻
type paneButton struct {
	used   bool
	starts int
	ends   time.Time
}

// PaneTabs は、内蔵ブラウザのタブの鍵と、それを決める会話の様子
type PaneTabs struct {
	mu       sync.Mutex
	marks    map[string]paneGrant
	grants   map[string]paneGrant
	keys     map[string]string // 鍵のハッシュ → 会話
	sessions map[string]*paneSession
	now      func() time.Time
}

// NewPaneTabs は、何も渡していないタブの鍵の記録を作る
func NewPaneTabs() *PaneTabs {
	return &PaneTabs{marks: map[string]paneGrant{}, grants: map[string]paneGrant{}, keys: map[string]string{}, sessions: map[string]*paneSession{}, now: time.Now}
}

func (p *PaneTabs) sessionLocked(id string) *paneSession {
	s := p.sessions[id]
	if s == nil {
		s = &paneSession{running: map[string]paneRun{}, left: map[string]paneRun{}, seq: randomHex(), changed: make(chan struct{})}
		p.sessions[id] = s
	}
	return s
}

// stepLocked は番号を替えて、待っている窓に知らせる
func (s *paneSession) stepLocked() {
	s.seq = randomHex()
	close(s.changed)
	s.changed = make(chan struct{})
}

// voidLocked は会話 session の鍵・印・渡し状を全部無効にする
func (p *PaneTabs) voidLocked(session string) {
	if s := p.sessions[session]; s != nil {
		s.cancelPanelLocked()
	}
	of := func(_ string, g paneGrant) bool { return g.session == session }
	maps.DeleteFunc(p.marks, of)
	maps.DeleteFunc(p.grants, of)
	maps.DeleteFunc(p.keys, func(_, s string) bool { return s == session })
}

// VoidAll は、どの会話の鍵・印・渡し状も無効にする
func (p *PaneTabs) VoidAll() {
	p.mu.Lock()
	defer p.mu.Unlock()
	clear(p.marks)
	clear(p.grants)
	clear(p.keys)
	for _, s := range p.sessions {
		s.cancelPanelLocked()
		s.stepLocked()
	}
}

// Start は、AI が内蔵ブラウザのツールを動かす前の知らせ call。開く matomezu の番地の数だけ印を返す
func (p *PaneTabs) Start(call aiwire.PaneCall) []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.now()
	past := func(_ string, g paneGrant) bool { return !g.expires.After(now) }
	maps.DeleteFunc(p.marks, past)
	maps.DeleteFunc(p.grants, past)
	s := p.sessionLocked(call.Session)
	lasts := time.Duration(min(max(call.Seconds, 0), int(paneRunMax/time.Second))) * time.Second
	s.running[call.Call] = paneRun{call.Panel,call.Touches, call.Types || call.Touches, now.Add(lasts)}
	s.used = true
	if s.button != nil {
		s.button.starts++
	}
	s.stepLocked()
	if call.Touches {
		p.voidLocked(call.Session)
	}
	marks := make([]string, 0, call.Opens)
	for range call.Opens {
		mark := randomHex()
		p.marks[mark] = paneGrant{session: call.Session, call: call.Call, expires: now.Add(paneMarkTTL)}
		marks = append(marks, mark)
	}
	return marks
}

// Heard は、会話 session が今動かしているツールの始まりの知らせを聞いているか。
// 呼び出しの id では照らさない（AI のプログラムが、ツールの中からほかのツールを呼ぶと、フックと呼び出しで id が違うことがある）
func (p *PaneTabs) Heard(session string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessions[session]
	if s == nil {
		return false
	}
	now := p.now()
	for _, r := range s.running {
		if r.ends.After(now) {
			return true
		}
	}
	return false
}

// End は、ツール call が終わった（失敗した物も）知らせ。使われなかった印を消す。会話がクリアされていれば、引き継いだ会話の物を消す
func (p *PaneTabs) End(session, call string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	maps.DeleteFunc(p.marks, func(_ string, g paneGrant) bool { return g.session == session && g.call == call })
	for _, s := range p.sessions {
		delete(s.left, call)
	}
	if s := p.sessions[session]; s != nil {
		delete(s.running, call)
		s.stepLocked()
	}
}

// leaveLocked は、会話 from の動いているツールを、終わりの知らせが来ないままターンが終わった物として s に置く
func (s *paneSession) leaveLocked(from *paneSession, now time.Time) {
	for call, r := range from.running {
		if grace := now.Add(paneStopGrace); r.ends.Before(grace) {
			r.ends = grace
		}
		s.left[call] = r
	}
	clear(from.running)
}

// lingersLocked は、終わりの知らせが来ないままターンが終わったツールが、もう終わっているはずになるまでの長さ（無ければ 0）
func (s *paneSession) lingersLocked(now time.Time) time.Duration {
	longest := time.Duration(0)
	for _, r := range s.left {
		longest = max(longest, r.ends.Sub(now))
	}
	return longest
}

// Lingers は、会話 session の、終わりの知らせが来ないままターンが終わったツールを待つ長さ（無ければ 0）
func (p *PaneTabs) Lingers(session string) time.Duration {
	p.mu.Lock()
	defer p.mu.Unlock()
	if s := p.sessions[session]; s != nil {
		return s.lingersLocked(p.now())
	}
	return 0
}

// paneButtonMax は、部品のボタンで開き終えた知らせを待つ長さの上限
const paneButtonMax = 2 * time.Minute

// Press は、会話 session の利用者が、部品のボタンで matomezu を開き始めた知らせ。このあと部品が動かすツールは、AI が使った物に数えない（Released）
func (p *PaneTabs) Press(session string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessionLocked(session)
	s.button = &paneButton{used: s.used, ends: p.now().Add(paneButtonMax)}
}

// Released は、部品がボタンの仕事を終えた知らせ。tools は、部品が動かした内蔵ブラウザのツールの数。
// 押してから始まったツールがその数だけなら、AI は使っていないので、使った印を押す前に戻す（戻さないと、次のターンを利用者が止めただけで、鍵が無効になる）
func (p *PaneTabs) Released(session string, tools int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessions[session]
	if s == nil || s.button == nil {
		return
	}
	b := s.button
	s.button = nil
	if b.ends.After(p.now()) && b.starts == tools && len(s.running) == 0 {
		s.used = b.used
	}
}

// Pressed は、会話 session の利用者が、部品のボタンで開いている途中か
func (p *PaneTabs) Pressed(session string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessions[session]
	return s != nil && s.button != nil && s.button.ends.After(p.now())
}

// Busy は、会話 session の内蔵ブラウザで、今開いても鍵を渡せないツールが動いているか、動いているかもしれないか
func (p *PaneTabs) Busy(session string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.sessions[session] != nil && p.touchedLocked(session)
}

// Stop は、会話 session のターンが終わったか、利用者が止めた（interrupted）知らせ。終わりの知らせが来ていないツールがあるか、
// ツールを使ったターンを利用者が止めたなら、残りの操作があとから届いても通らないように、その会話の鍵を無効にする
// （部品のボタンが動かしているツールも、AI の物と見分けずに無効にする。利用者はもう一度押せばよい）
func (p *PaneTabs) Stop(session string, interrupted bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessions[session]
	if s == nil {
		return
	}
	cut := len(s.running) > 0 || interrupted && s.used
	s.used = false
	if s.button != nil {
		s.button.used = false
	}
	if !cut {
		return
	}
	p.voidLocked(session)
	s.leaveLocked(s, p.now())
	s.stepLocked()
}

// Replace は、会話 session が、同じ AI のプログラム by の前の会話に置き換わっていれば、前の会話の物を全部消し、終わっていないツールだけを引き継ぐ
// （会話をクリアしても、同じブラウザを、会話の id の替わった AI が動かせるため）
func (p *PaneTabs) Replace(session string, by aiProgram) {
	if by.Host == "" {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.sessionLocked(session)
	for id, s := range p.sessions {
		if id != session && s.program.is(by) {
			p.voidLocked(id)
			s.stepLocked()
			maps.Copy(now.left, s.left)
			now.leaveLocked(s, p.now())
			delete(p.sessions, id)
		}
	}
	now.program = by.over(now.program)
}

// Enter は、印 mark で文書を開いた頼みに、渡し状を返す。印は 1 度で消える。
// 窓の中身を扱えるツールが動いている間に開いた文書と、止めたツールが残っているかもしれない間には渡さない（開かせたのがそのツールかもしれない）
func (p *PaneTabs) Enter(mark string) (grant string, ok bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.now()
	m, found := p.marks[mark]
	delete(p.marks, mark)
	if !found || !m.expires.After(now) || p.touchedLocked(m.session) {
		return "", false
	}
	grant = randomHex()
	p.grants[grant] = paneGrant{session: m.session, call: m.call, expires: now.Add(paneMarkTTL)}
	return grant, true
}

func (p *PaneTabs) touchedLocked(session string) bool {
	s := p.sessions[session]
	return s == nil || s.lingersLocked(p.now()) > 0 ||
		slices.ContainsFunc(slices.Collect(maps.Values(s.running)), func(r paneRun) bool { return r.touches })
}

// Accept は、渡し状と引き換えに、文書が作った鍵 secret を受ける。渡し状は 1 度で消える
func (p *PaneTabs) Accept(grant, secret string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	g, found := p.grants[grant]
	delete(p.grants, grant)
	if !found || !g.expires.After(p.now()) || p.touchedLocked(g.session) || len(secret) < 32 {
		return false
	}
	h := hashOf(secret)
	if _, used := p.keys[h]; used {
		return false
	}
	p.keys[h] = g.session
	return true
}

// Check は、鍵 secret と、押した時の番号 seq を添えた頼みを断る理由（空なら通す）
func (p *PaneTabs) Check(secret, seq string) PaneRefusal {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessions[p.keys[hashOf(secret)]]
	switch {
	case s == nil:
		return PaneNoKey
	case len(s.running) > 0:
		return PaneToolRunning
	case seq != s.seq:
		return PaneOldInput
	}
	return ""
}

// Now は、鍵 secret のタブの様子と、それが変わったら閉じる物
func (p *PaneTabs) Now(secret string) (state paneState, changed <-chan struct{}) {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.sessions[p.keys[hashOf(secret)]]
	if s == nil {
		return paneState{}, nil
	}
	types := slices.ContainsFunc(slices.Collect(maps.Values(s.running)), func(r paneRun) bool { return r.types })
	return paneState{Live: true, Input: s.seq, Running: len(s.running) > 0, Types: types}, s.changed
}

// Holds は、鍵 secret が生きているか
func (p *PaneTabs) Holds(secret string) bool {
	state, _ := p.Now(secret)
	return state.Live
}
