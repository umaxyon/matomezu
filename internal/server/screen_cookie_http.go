package server

// 画面 cookie の HTTP の側: 画面からの入口を包んで鍵のある頼みだけを通し、コードと引き換えに cookie を置く。鍵とコードを持つのは screen_cookie.go

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

// cookieAge は cookie の有効期間
const cookieAge = 400 * 24 * time.Hour

// screenRoleKey は、画面からの頼みの context に、頼んだブラウザの画面 cookie の役を置くキー
type screenRoleKey struct{}

// roleOf は、画面 cookie で包んだ口（screen・screenForVisitors・screenForDrawing・drawOnly）の中で、頼んだブラウザの画面 cookie の役
func roleOf(r *http.Request) CookieRole {
	role, _ := r.Context().Value(screenRoleKey{}).(CookieRole)
	return role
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
