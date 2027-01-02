package server

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"sync"
	"time"
)

// 画面 cookie: 画面からの入口（screen で包んだ物）は、画面 cookie を持つブラウザの cookie の鍵がある頼みだけを通す。
// 鍵はブラウザの cookie にだけ置き、常駐は鍵のハッシュだけを持つ。鍵を渡すコードは 2 つ:
//   - 常駐がブラウザを開く URL のコード: その URL にだけ載せ、どの呼び出しの結果にも載せない（matomezu open）
//   - 画面コード: 画面がほかのマシンのブラウザのために出し（画面からの呼び出しの結果にだけ載せる）、利用者がほかのマシンのブラウザで打つ。1 つだけ持ち、出し直すと前の物は消える。
//     打ち間違いは、打った者を問わずコードごとに数え、上限で消す
// AI はコードも鍵も受け取れず、自分では画面の頼みを通せない。鍵ごとに、役（CookieRole）と、コードを受けたブラウザの名前と開いた所を持ち、画面の一覧で取り消せる

const (
	// cookieCodeTTL はcookie のコードが使える長さ（常駐がブラウザを開く URL のコードも画面コードも）
	cookieCodeTTL = 5 * time.Minute
	// cookieUsedEvery は、使った時刻を保存し直す間隔（頼みのたびには書かない）
	cookieUsedEvery = 10 * time.Minute
	// browserCodeDigits は画面コードの桁数
	browserCodeDigits = 6
	// browserCodeTries は、画面コードを打ち間違えてよい回数（超えたらそのコードは消える）
	browserCodeTries = 5
)

// CookieRole は画面 cookie の役
type CookieRole string

const (
	// CookieRoleUser は、手元の画面と同じに使える役
	CookieRoleUser CookieRole = "user"
	// CookieRoleVisitor は、ビジターの役: ビジターにも開く口（screenForVisitors・screenForDrawing）だけを使え、何も書けない
	CookieRoleVisitor CookieRole = "visitor"
	// CookieRoleDraw は、裏窓の役: AI に頼まれてページを描くために常駐が見えない形で起こしたブラウザの役。
	// 読む口（screenForDrawing）と描く口だけを使え、何も書けない。鍵は覚えず（保存も一覧もしない）、撮り終えたら消す
	CookieRoleDraw CookieRole = "draw"
	// CookieRolePane は、内蔵ブラウザの役: 利用者の役と同じ物を読める（screenNotInPane で包む口を除く）が、書くには、頼みごとにタブの鍵が要る（pane_tabs.go）。
	// 鍵は覚えない（保存も一覧もしない）
	CookieRolePane CookieRole = "pane"
)

// maxCookieKeys は役ごとに持つ鍵の数の上限（最後に使った順に残す。知らない役は 0）
var maxCookieKeys = map[CookieRole]int{CookieRoleUser: 20, CookieRoleVisitor: 100}

// CookieKey は画面 cookie を持つブラウザの鍵のハッシュと、最後に使った時刻・役・コードを受けたブラウザ（User-Agent から決めた名前）と開いた所（ループバックなら空）・足した時刻
type CookieKey struct {
	Hash    string     `json:"hash"`
	Used    time.Time  `json:"used"`
	Role    CookieRole `json:"role,omitempty"`
	Browser string     `json:"browser,omitempty"`
	OS      string     `json:"os,omitempty"`
	From    string     `json:"from,omitempty"`
	Added   time.Time  `json:"added,omitzero"`
}

// browserCode は画面コードの中身
type browserCode struct {
	code   string
	expiry time.Time
	missed int
}

// ScreenCookies は画面 cookie（コードと鍵のハッシュ）。save は鍵の並びが変わったときの保存（無ければ保存しない）
type ScreenCookies struct {
	mu          sync.Mutex
	codes       map[string]time.Time // 常駐がブラウザを開く URL のコード → 期限
	browserCode *browserCode         // 画面コード（無ければ nil）
	keys        []CookieKey
	saved       map[string]time.Time     // ハッシュ → 保存した使った時刻
	revoked     map[string]chan struct{} // ハッシュ → 取り消したら閉じる（その鍵でつないでいる知らせを切る）
	save        func([]CookieKey) error
	now         func() time.Time
	drawCodes   map[string]drawGrant // 裏窓の役のコード → 描く物と期限
	draws       map[string]drawGrant // 裏窓の役の鍵のハッシュ → 描く物と期限
	panes       map[string]bool      // 内蔵ブラウザの役の鍵のハッシュ
}

// drawGrant は、裏窓の役のコードか鍵が名指す描く物（shot）と、使える期限
type drawGrant struct {
	shot    string
	expires time.Time
}

// NewScreenCookies は、保存してあった鍵 keys を持つ画面 cookie を作る（役の無い鍵は、役ができる前に手元で作った物なので利用者の役）
func NewScreenCookies(keys []CookieKey, save func([]CookieKey) error) *ScreenCookies {
	p := &ScreenCookies{codes: map[string]time.Time{}, keys: append([]CookieKey(nil), keys...), saved: map[string]time.Time{}, revoked: map[string]chan struct{}{}, save: save, now: time.Now, drawCodes: map[string]drawGrant{}, draws: map[string]drawGrant{}, panes: map[string]bool{}}
	for i, k := range p.keys {
		if k.Role == "" {
			p.keys[i].Role = CookieRoleUser
		}
		p.saved[k.Hash] = k.Used
	}
	return p
}

func randomHex() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err) // 乱数が読めないなら、鍵を作れない
	}
	return hex.EncodeToString(b)
}

func hashOf(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

// NewCode は使い捨てのcookie のコードを作る（期限の過ぎたコードは捨てる）
func (p *ScreenCookies) NewCode() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.now()
	for c, exp := range p.codes {
		if !exp.After(now) {
			delete(p.codes, c)
		}
	}
	code := randomHex()
	p.codes[code] = now.Add(cookieCodeTTL)
	return code
}

// DropCode はコードを使えなくする（ブラウザを開けなかったとき）
func (p *ScreenCookies) DropCode(code string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.codes, code)
}

// NewPane は、内蔵ブラウザの役の鍵（覚えない）を作って返す
func (p *ScreenCookies) NewPane() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	secret := randomHex()
	p.panes[hashOf(secret)] = true
	return secret
}

// isPane は、鍵 secret が内蔵ブラウザの役の物か
func (p *ScreenCookies) isPane(secret string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.panes[hashOf(secret)]
}

// drawTTL は、裏窓の役のコードと鍵が使える長さ（撮り終えたら、それより前に消す）
const drawTTL = time.Minute

// NewDrawCode は、描く物 shot を裏窓に渡すコード（常駐が裏窓を開く URL にだけ載せる）
func (p *ScreenCookies) NewDrawCode(shot string) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	code := randomHex()
	p.drawCodes[code] = drawGrant{shot: shot, expires: p.now().Add(drawTTL)}
	return code
}

// RedeemDraw は、裏窓の役のコードを 1 度だけ受け付け、裏窓の役の鍵（覚えない）を作って返す
func (p *ScreenCookies) RedeemDraw(code string) (secret, shot string, ok bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.now()
	c, found := p.drawCodes[code]
	delete(p.drawCodes, code)
	if !found || !c.expires.After(now) {
		return "", "", false
	}
	secret = randomHex()
	p.draws[hashOf(secret)] = drawGrant{shot: c.shot, expires: now.Add(drawTTL)}
	return secret, c.shot, true
}

// DropDraw は、描く物 shot のコードと鍵を消す（撮り終えたとき）
func (p *ScreenCookies) DropDraw(shot string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for c, d := range p.drawCodes {
		if d.shot == shot {
			delete(p.drawCodes, c)
		}
	}
	for h, d := range p.draws {
		if d.shot == shot {
			delete(p.draws, h)
		}
	}
}

// drawShotOf は、裏窓の役の鍵が名指す描く物（裏窓の役の鍵でなければ空）
func (p *ScreenCookies) drawShotOf(secret string) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	d, ok := p.draws[hashOf(secret)]
	if !ok || !d.expires.After(p.now()) {
		return ""
	}
	return d.shot
}

// Visit は、コードを受けたブラウザ（鍵に覚える名前と開いた所）
type Visit struct {
	Browser string
	OS      string
	From    string
}

// Redeem は常駐がブラウザを開く URL のコードを 1 度だけ受け付け、利用者の役の鍵を返す。今の鍵がその役で使えるときは、開いている窓が使い続けられるようにそのまま返す。コードが無い・使った・期限切れなら false
func (p *ScreenCookies) Redeem(code, current string, v Visit) (secret string, ok bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.now()
	exp, found := p.codes[code]
	delete(p.codes, code)
	if !found || !exp.After(now) {
		return "", false
	}
	if key, ok := p.findLocked(current, v, now); ok && key.Role == CookieRoleUser {
		return current, true
	}
	return p.addKeyLocked(CookieRoleUser, v, now), true
}

// NewBrowserCode は画面コードを作る（前の画面コードは消える）。期限を返す。画面コードで渡す鍵は、いつもビジターの役
func (p *ScreenCookies) NewBrowserCode() (code string, expiry time.Time) {
	p.mu.Lock()
	defer p.mu.Unlock()
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		panic(err) // 乱数が読めないなら、コードを作れない
	}
	code = fmt.Sprintf("%0*d", browserCodeDigits, n.Int64())
	p.browserCode = &browserCode{code: code, expiry: p.now().Add(cookieCodeTTL)}
	return code, p.browserCode.expiry
}

// RedeemBrowserCode は画面コードを 1 度だけ受け付け、ビジターの役の新しい鍵を作って返す。
// 違えば打ち間違いを数え、browserCodeTries を超えたらコードを消す。期限切れ・無いなら false
func (p *ScreenCookies) RedeemBrowserCode(code string, v Visit) (secret string, ok bool) {
	code = strings.Join(strings.Fields(code), "")
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.now()
	s := p.browserCode
	if s == nil {
		return "", false
	}
	if !s.expiry.After(now) {
		p.browserCode = nil
		return "", false
	}
	if subtle.ConstantTimeCompare([]byte(code), []byte(s.code)) != 1 {
		s.missed++
		if s.missed >= browserCodeTries {
			p.browserCode = nil
		}
		return "", false
	}
	p.browserCode = nil
	return p.addKeyLocked(CookieRoleVisitor, v, now), true
}

// addKeyLocked は新しい鍵を足して保存し、鍵を返す（p.mu を持って呼ぶ）
func (p *ScreenCookies) addKeyLocked(role CookieRole, v Visit, now time.Time) string {
	secret := randomHex()
	p.keys = append(p.keys, CookieKey{Hash: hashOf(secret), Used: now, Role: role, Browser: v.Browser, OS: v.OS, From: v.From, Added: now})
	p.trim()
	p.persist()
	return secret
}

// trim は鍵を、役ごとに、最後に使った順に maxCookieKeys の件数へ絞る（外した鍵でつないでいる知らせも切る）
func (p *ScreenCookies) trim() {
	sort.SliceStable(p.keys, func(i, j int) bool { return p.keys[i].Used.After(p.keys[j].Used) })
	count := map[CookieRole]int{}
	kept := p.keys[:0]
	for _, k := range p.keys {
		count[k.Role]++
		if count[k.Role] > maxCookieKeys[k.Role] {
			p.cutLocked(k.Hash)
			continue
		}
		kept = append(kept, k)
	}
	p.keys = kept
}

func (p *ScreenCookies) persist() {
	if p.save == nil {
		return
	}
	if p.save(append([]CookieKey(nil), p.keys...)) == nil {
		for _, k := range p.keys {
			p.saved[k.Hash] = k.Used
		}
	}
}

// find は鍵の CookieKey（合えば最後に使った時刻を更新し、しばらく経っていれば保存し直す）。
// 名前を覚えていない鍵（名前を覚える前に作った物）は、使ったブラウザ v の名前を覚えて保存し直す（開いた所は作ったときの物のまま）
func (p *ScreenCookies) find(secret string, v Visit) (CookieKey, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.findLocked(secret, v, p.now())
}

// findLocked はロックを持ったまま鍵を確かめ、使った時刻を更新する
func (p *ScreenCookies) findLocked(secret string, v Visit, now time.Time) (CookieKey, bool) {
	if secret == "" {
		return CookieKey{}, false
	}
	h := hashOf(secret)
	if d, ok := p.draws[h]; ok {
		return CookieKey{Hash: h, Role: CookieRoleDraw}, d.expires.After(now)
	}
	if p.panes[h] {
		return CookieKey{Hash: h, Role: CookieRolePane}, true
	}
	for i := range p.keys {
		if subtle.ConstantTimeCompare([]byte(p.keys[i].Hash), []byte(h)) == 1 {
			p.keys[i].Used = now
			named := p.keys[i].Browser == "" && p.keys[i].OS == "" && (v.Browser != "" || v.OS != "")
			if named {
				p.keys[i].Browser, p.keys[i].OS = v.Browser, v.OS
			}
			if named || now.Sub(p.saved[h]) >= cookieUsedEvery {
				p.persist()
			}
			return p.keys[i], true
		}
	}
	return CookieKey{}, false
}

// browserIDLen は、画面に見せる鍵の id（ハッシュの頭）の長さ
const browserIDLen = 16

// ScreenBrowser は、画面の一覧に見せる 1 つのブラウザ（鍵の id はハッシュの頭。鍵そのものは見せない）
type ScreenBrowser struct {
	ID      string     `json:"id"`
	Role    CookieRole `json:"role"`
	Browser string     `json:"browser,omitempty"`
	OS      string     `json:"os,omitempty"`
	From    string     `json:"from,omitempty"`
	Used    time.Time  `json:"used"`
	Current bool       `json:"current,omitempty"` // 頼んだブラウザ自身
}

// Browsers は、鍵を持つブラウザの一覧（最後に使った順）。secret は頼んだブラウザの鍵
func (p *ScreenCookies) Browsers(secret string) []ScreenBrowser {
	own := hashOf(secret)
	p.mu.Lock()
	defer p.mu.Unlock()
	keys := append([]CookieKey(nil), p.keys...)
	sort.SliceStable(keys, func(i, j int) bool { return keys[i].Used.After(keys[j].Used) })
	out := make([]ScreenBrowser, len(keys))
	for i, k := range keys {
		out[i] = ScreenBrowser{ID: k.Hash[:browserIDLen], Role: k.Role, Browser: k.Browser, OS: k.OS, From: k.From, Used: k.Used, Current: k.Hash == own}
	}
	return out
}

// Revoke は、id（一覧の id）の鍵を消し、その鍵でつないでいる知らせを切る。無ければ false
func (p *ScreenCookies) Revoke(id string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	for i, k := range p.keys {
		if len(id) == browserIDLen && strings.HasPrefix(k.Hash, id) {
			p.keys = append(p.keys[:i], p.keys[i+1:]...)
			p.cutLocked(k.Hash)
			p.persist()
			return true
		}
	}
	return false
}

// cutLocked は、ハッシュの鍵でつないでいる知らせを切る（p.mu を持って呼ぶ）
func (p *ScreenCookies) cutLocked(hash string) {
	if ch, ok := p.revoked[hash]; ok {
		close(ch)
		delete(p.revoked, hash)
	}
}

// Revoked は、鍵 secret が取り消されたら閉じる通り道（知らせをつないでいる間に見る）。今の鍵でなければ閉じた物。内蔵ブラウザの役の鍵は取り消せないので、閉じない物（nil）
func (p *ScreenCookies) Revoked(secret string) <-chan struct{} {
	h := hashOf(secret)
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.panes[h] {
		return nil
	}
	for _, k := range p.keys {
		if k.Hash == h {
			ch, ok := p.revoked[h]
			if !ok {
				ch = make(chan struct{})
				p.revoked[h] = ch
			}
			return ch
		}
	}
	ch := make(chan struct{})
	close(ch)
	return ch
}
