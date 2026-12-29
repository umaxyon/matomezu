package server

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"slices"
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
	// cookieAge は cookie の有効期間
	cookieAge = 400 * 24 * time.Hour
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

// screenRoleKey は、画面からの頼みの context に、頼んだブラウザの画面 cookie の役を置くキー
type screenRoleKey struct{}

// roleOf は、画面 cookie で包んだ口（screen・screenForVisitors・screenForDrawing・drawOnly）の中で、頼んだブラウザの画面 cookie の役
func roleOf(r *http.Request) CookieRole {
	role, _ := r.Context().Value(screenRoleKey{}).(CookieRole)
	return role
}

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

// cookieName は常駐ごとの cookie の名前（cookie は port で分かれないので、port を入れて、同じ名前の別の常駐の物とぶつからないようにする）
func cookieName(r *http.Request) string {
	_, port, err := net.SplitHostPort(r.Host)
	if err != nil {
		port = "0"
	}
	return "matomezu-" + port
}

// withCookie は、役が roles のどれかの画面 cookie を持つブラウザの頼みだけを、役を context に置いて通す。
// LAN の画面の入口で受けた頼みは、鍵の役を問わずビジターの役とする（LAN のブラウザはいつもビジター）。
// 鍵の無い・知らないブラウザは cookie-required、ビジターが使えない口は visitor-refused で断る（画面は、cookie-required のときだけ開き方の案内へ移る）
func (o Options) withCookie(h http.HandlerFunc, roles ...CookieRole) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(cookieName(r))
		if err != nil {
			http.Error(w, "cookie-required", http.StatusForbidden)
			return
		}
		k, ok := o.Cookies.find(c.Value, visitOf(r))
		role := k.Role
		if lanScreenOf(r.Context()) != nil {
			// 裏窓と内蔵ブラウザの役の鍵は、この PC の中のブラウザだけが使う
			if role == CookieRoleDraw || role == CookieRolePane {
				ok = false
			}
			role = CookieRoleVisitor
		}
		switch {
		case !ok:
			http.Error(w, "cookie-required", http.StatusForbidden)
		case !slices.Contains(roles, role) && role == CookieRoleVisitor:
			http.Error(w, "visitor-refused", http.StatusForbidden)
		case !slices.Contains(roles, role) && role == CookieRolePane:
			http.Error(w, paneNeedsUsualBrowser, http.StatusForbidden)
		case !slices.Contains(roles, role):
			http.Error(w, "cookie-required", http.StatusForbidden)
		default:
			h(w, r.WithContext(context.WithValue(r.Context(), screenRoleKey{}, role)))
		}
	}
}

// cookieSecret は、頼みの画面 cookie の鍵（screen で包んだ口の中で読む。無ければ空）
func cookieSecret(r *http.Request) string {
	if c, err := r.Cookie(cookieName(r)); err == nil {
		return c.Value
	}
	return ""
}

// setScreenCookie は、鍵を画面 cookie に置く（HTTPS で受けたら Secure も付ける）
func setScreenCookie(w http.ResponseWriter, r *http.Request, secret string) {
	http.SetCookie(w, &http.Cookie{
		Name: cookieName(r), Value: secret, Path: "/", HttpOnly: true, Secure: r.TLS != nil, SameSite: http.SameSiteStrictMode,
		MaxAge: int(cookieAge / time.Second),
	})
}

// visitOf は、コードを受けたブラウザ（User-Agent から決めた名前と、ループバックでなければ相手の番地）
func visitOf(r *http.Request) Visit {
	browser, os := userAgentOf(r.UserAgent())
	v := Visit{Browser: browser, OS: os}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		if ip := net.ParseIP(host); ip != nil && !ip.IsLoopback() {
			v.From = ip.String()
		}
	}
	return v
}

// userAgentOf は、User-Agent からブラウザと OS の名前を決める（分からなければ空）。
// User-Agent はブラウザが名乗る物で、どのブラウザも別のブラウザの名前を含めるので、含めない名前から順に見る（公式の決まりではない）
func userAgentOf(ua string) (browser, os string) {
	has := func(s string) bool { return strings.Contains(ua, s) }
	switch {
	case has("Edg/"):
		browser = "Edge"
	case has("OPR/"):
		browser = "Opera"
	case has("Firefox/"):
		browser = "Firefox"
	case has("Chrome/") || has("CriOS/"):
		browser = "Chrome"
	case has("Safari/") && has("Version/"):
		browser = "Safari"
	}
	switch {
	case has("iPhone"):
		os = "iPhone"
	case has("iPad"):
		os = "iPad"
	case has("Android"):
		os = "Android"
	case has("Windows"):
		os = "Windows"
	case has("CrOS"):
		os = "ChromeOS"
	case has("Macintosh") || has("Mac OS X"):
		os = "Mac"
	case has("Linux"):
		os = "Linux"
	}
	return browser, os
}

// screen は「画面から」の入口を包む（この常駐の画面からの頼みで、利用者の役の画面 cookie を持つブラウザから）。LAN の画面の入口でも通す。
// 内蔵ブラウザの役のブラウザからは、タブの鍵を添えた頼みだけを通す（書く頼みは、利用者が押したと分かる物だけ）。
// 書く頼みの本文は JSON だけ。media を書けば、その種類だけ（バイト列を受ける口は octetStream）
func (o Options) screen(h http.HandlerFunc, media ...string) http.Handler {
	wrapped := o.withCookie(o.withPaneKey(h, true), CookieRoleUser, CookieRolePane)
	if len(media) == 1 {
		return screenRoute{sameOriginWith(media[0], wrapped)}
	}
	return screenRoute{sameOrigin(wrapped)}
}

// screenByWindow は、利用者が押さなくても窓が自分で送る「画面から」の入口を包む（screen と違い、内蔵ブラウザの役でも、押した時を問わない。タブの鍵は要る）。
// 包むのは、窓の様子を知らせる口と、書庫も設定も変えずに調べるだけの口だけ
func (o Options) screenByWindow(h http.HandlerFunc) http.Handler {
	return screenRoute{sameOrigin(o.withCookie(o.withPaneKey(h, false), CookieRoleUser, CookieRolePane))}
}

// screenNotInPane は、内蔵ブラウザに出さない「画面から」の入口を包む（AI が画面から読めるので、許可の問い・自動判定の断り・実行ログの中身を読む口と、許可の問いに答える口）
func (o Options) screenNotInPane(h http.HandlerFunc) http.Handler {
	return screenRoute{sameOrigin(o.withCookie(h, CookieRoleUser))}
}

// screenForVisitors は、ビジターにも開く「画面から」の入口を包む（利用者・内蔵ブラウザ・ビジターの役の画面 cookie を持つブラウザから）。
// 包むのは、何も書かず、窓の様子（AI の view・show・warning）にも関わらない読み取りの口だけ
func (o Options) screenForVisitors(h http.HandlerFunc) http.Handler {
	return screenRoute{sameOrigin(o.withCookie(h, CookieRoleUser, CookieRolePane, CookieRoleVisitor))}
}

// screenForDrawing は、裏窓の役にも開く読み取りの口を包む（利用者・内蔵ブラウザ・ビジター・裏窓の役の画面 cookie を持つブラウザから）。
// 包むのは、screenForVisitors で包める口のうち、ページを描くのに読む物（データ・プラグインのファイル・アセット）だけ
func (o Options) screenForDrawing(h http.HandlerFunc) http.Handler {
	return screenRoute{sameOrigin(o.withCookie(h, CookieRoleUser, CookieRolePane, CookieRoleVisitor, CookieRoleDraw))}
}

// drawOnly は、裏窓の役のブラウザだけが使う口を包む（描く物を読む・描き終えたと知らせる）
func (o Options) drawOnly(h http.HandlerFunc) http.Handler {
	return screenRoute{sameOrigin(o.withCookie(h, CookieRoleDraw))}
}

// octetStream は、本文にバイト列を受ける口の本文の種類
const octetStream = "application/octet-stream"

// giveCookie は GET /cookie?code=…。コードを受け付けて鍵を cookie に置き、画面へ戻す
func (o Options) giveCookie(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	current := cookieSecret(r)
	secret, ok := o.Cookies.Redeem(r.URL.Query().Get("code"), current, visitOf(r))
	if !ok {
		http.Error(w, "the cookie code is not valid", http.StatusForbidden)
		return
	}
	if secret != current {
		setScreenCookie(w, r, secret)
	}
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

// giveCookieByBrowserCode は POST /cookie/code（本文 {"code"}。画面 cookie の無いブラウザの開き方の案内から）。
// 画面コードを受け付けたら鍵を cookie に置いて {"ok": true}、違えば {"ok": false}（数は返さない）
func (o Options) giveCookieByBrowserCode(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		Code string `json:"code"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	secret, ok := o.Cookies.RedeemBrowserCode(in.Code, visitOf(r))
	if ok {
		setScreenCookie(w, r, secret)
	}
	writeJSON(w, map[string]any{"ok": ok})
}

// browserCodeAPI は POST /api/screen/code（画面から）。画面コード（ビジターの役の鍵を渡す）を出す
func (o Options) browserCodeAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	code, expiry := o.Cookies.NewBrowserCode()
	writeJSON(w, map[string]any{"code": code, "expiry": expiry})
}

// browsersAPI は GET /api/screen/browsers（画面から）。画面 cookie を持つブラウザの一覧
func (o Options) browsersAPI(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]any{"browsers": o.Cookies.Browsers(cookieSecret(r))})
}

// revokeBrowserAPI は POST /api/screen/browsers/revoke（画面から。本文 {"id"}）。そのブラウザの鍵を取り消す
func (o Options) revokeBrowserAPI(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&in); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	writeJSON(w, map[string]any{"ok": o.Cookies.Revoke(in.ID)})
}

// openScreen は、cookie のコード付きの URL でブラウザを開く。開けなければコードを捨てて理由を返す
func (o Options) openScreen() error {
	code := o.Cookies.NewCode()
	if err := o.Open(o.URL + "cookie?code=" + url.QueryEscape(code)); err != nil {
		o.Cookies.DropCode(code)
		return err
	}
	return nil
}

// openAPI は POST /api/open（合言葉つき）と、内蔵ブラウザの窓からの POST /api/pane/open（タブの鍵が無効になった窓からも頼める）。cookie のコード付きでブラウザを開く（コードは返さない）
func (o Options) openAPI(w http.ResponseWriter, _ *http.Request) {
	if o.Open == nil {
		writeJSON(w, map[string]any{"ok": false, "reason": "no-browser"})
		return
	}
	if err := o.openScreen(); err != nil {
		writeJSON(w, map[string]any{"ok": false, "reason": "no-browser", "detail": err.Error(), "url": o.URL})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}
