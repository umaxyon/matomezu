package npmreg

// npm のレジストリから、パッケージの版の表と中身を取って確かめる。npm は起動せず、パッケージのスクリプトも走らせない。
// レジストリと認証は npm の設定の順に決める: 環境変数 npm_config_registry（大文字でも）→ 利用者の .npmrc（NPM_CONFIG_USERCONFIG か ~/.npmrc）の
// registry=・@<スコープ>:registry=・//<ホストと道>/:_authToken= → https://registry.npmjs.org/。トークンは、その鍵が名指すホストと道の下にだけ、https か localhost のときに送る（リダイレクトの先も同じ）。
// レジストリとトークンの値の ${名前} は、npm と同じく環境変数の値にする

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/Masterminds/semver/v3"
)

// Default は、npm の設定に無いときのレジストリ
const Default = "https://registry.npmjs.org/"

var (
	// ErrNotFound は、レジストリにそのパッケージか、合う版が無い
	ErrNotFound = errors.New("not found in the npm registry")
	// ErrIntegrity は、落とした中身が、レジストリの書く integrity と合わない（integrity が無いのも）
	ErrIntegrity = errors.New("the package does not match its integrity")
	// ErrTooLarge は、落とす物が上限より大きい
	ErrTooLarge = errors.New("too large")
	// ErrRegistryURL は、npm の設定のレジストリが、http か https の URL として読めないか、クエリや # のあとを持つ
	ErrRegistryURL = errors.New("the npm registry in the npm settings must be an http or https URL without a query")
	// ErrRegistryUser は、npm の設定のレジストリの URL に、利用者名か鍵が入っている
	ErrRegistryUser = errors.New("the npm registry URL must not have a user name or a password in it: use _authToken in .npmrc")
	// ErrPlainTarball は、https のレジストリが、https でない所のパッケージの中身を指した
	ErrPlainTarball = errors.New("the npm registry is https, but it points to a package that is not on https")
	// ErrRegistryUnset は、npm の設定のレジストリが ${名前} を持ち、その環境変数が常駐に無い
	ErrRegistryUnset = errors.New("the npm registry in the npm settings names an environment variable that is not set")
	// ErrTokenUnset は、.npmrc のトークンが ${名前} で、その環境変数が常駐に無い
	ErrTokenUnset = errors.New("the token in .npmrc names an environment variable that is not set")
)

// Config は、npm の設定から読んだレジストリと認証
type Config struct {
	registry string            // ${名前} のまま
	scopes   map[string]string // スコープ（@you）→ レジストリ（${名前} のまま）
	tokens   map[string]string // //ホスト/道/ → トークン（${名前} のまま）
	getenv   func(string) string
}

// Load は、npm の設定を読む。getenv は環境変数、home はホームのフォルダ
func Load(getenv func(string) string, home string) Config {
	c := Config{registry: Default, scopes: map[string]string{}, tokens: map[string]string{}, getenv: getenv}
	rc := firstEnv(getenv, "npm_config_userconfig", "NPM_CONFIG_USERCONFIG")
	if rc == "" && home != "" {
		rc = filepath.Join(home, ".npmrc")
	}
	c.readRC(rc)
	if v := firstEnv(getenv, "npm_config_registry", "NPM_CONFIG_REGISTRY"); v != "" {
		c.registry = v
	}
	return c
}

// FromEnv は、この常駐の環境変数とホームから読んだ npm の設定（読むたびに読み直す。利用者が .npmrc を直したら次から効く）
func FromEnv() Config {
	home, _ := os.UserHomeDir()
	return Load(os.Getenv, home)
}

func firstEnv(getenv func(string) string, names ...string) string {
	for _, n := range names {
		if v := strings.TrimSpace(getenv(n)); v != "" {
			return v
		}
	}
	return ""
}

// readRC は、npm の設定のファイル path の registry=・@スコープ:registry=・:_authToken= を読む（後の行が勝つ）
func (c *Config) readRC(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	lines := bufio.NewScanner(f)
	for lines.Scan() {
		line := strings.TrimSpace(lines.Text())
		if strings.HasPrefix(line, "#") || strings.HasPrefix(line, ";") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.Trim(strings.TrimSpace(value), `"'`)
		switch {
		case key == "registry":
			c.registry = value
		case strings.HasPrefix(key, "@") && strings.HasSuffix(key, ":registry"):
			c.scopes[strings.TrimSuffix(key, ":registry")] = value
		case strings.HasPrefix(key, "//") && strings.HasSuffix(key, ":_authToken"):
			c.tokens[withSlash(strings.TrimSuffix(key, ":_authToken"))] = value
		}
	}
}

func withSlash(u string) string {
	if strings.HasSuffix(u, "/") {
		return u
	}
	return u + "/"
}

// Registry は、パッケージ name を取るレジストリ（末尾は /。スコープのレジストリがあればそれ）
func (c Config) Registry(name string) (string, error) {
	raw := c.registry
	if scope, _, ok := strings.Cut(name, "/"); ok && strings.HasPrefix(scope, "@") {
		if r, ok := c.scopes[scope]; ok {
			raw = r
		}
	}
	reg, err := c.expand(raw, ErrRegistryUnset)
	if err != nil {
		return "", err
	}
	return withSlash(reg), nil
}

var envRef = regexp.MustCompile(`\$\{([^}]+)\}`)

// expand は、npm の設定の値 raw の ${名前} を、環境変数の値にする。値の無い名前があれば、その名前を添えた errUnset
func (c Config) expand(raw string, errUnset error) (string, error) {
	var unset []string
	out := envRef.ReplaceAllStringFunc(raw, func(m string) string {
		name := envRef.FindStringSubmatch(m)[1]
		v := c.getenv(name)
		if v == "" {
			unset = append(unset, name)
		}
		return v
	})
	if len(unset) > 0 {
		return "", fmt.Errorf("%w: %s", errUnset, strings.Join(unset, ", "))
	}
	return out, nil
}

// Loopback は、host がこのマシンを指すか（localhost か、ループバックの IP）
func Loopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// safe は、u への通信をほかの人に読まれないか（https か、このマシン）
func safe(u *url.URL) bool {
	return u.Scheme == "https" || Loopback(u.Hostname())
}

func hasHTTPS(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https"
}

// ShownURL は、文・ログ・記録に出してよい形の URL: 利用者名と鍵、クエリ、# のあとを除く
func ShownURL(u *url.URL) string {
	s := *u
	s.Opaque, s.User, s.RawQuery, s.ForceQuery, s.Fragment, s.RawFragment = "", nil, "", false, "", ""
	return s.String()
}

// shownText は、文字のままの URL の ShownURL（読めなければ、元の文字を出さない）
func shownText(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "a broken URL"
	}
	return ShownURL(u)
}

// CleanError は、http.Client の err の文から、URL の利用者名と鍵とクエリを除く
func CleanError(err error) error {
	ue, ok := errors.AsType[*url.Error](err)
	if !ok {
		return err
	}
	ue.URL = shownText(ue.URL)
	if ue.Op == "parse" || strings.Contains(ue.Err.Error(), "Location header") { // 読めない URL と行き先は、中の文に元の文字が入る
		ue.Err = errors.New("the address could not be read")
	}
	return err
}

// tokenKey は、URL u を名指す鍵のうち一番長い物（無ければ空）。道に .. がある URL は、鍵の道の外へ出られるので、どの鍵にも合わない
func (c Config) tokenKey(u *url.URL) string {
	if slices.Contains(strings.Split(u.Path, "/"), "..") {
		return ""
	}
	at := withSlash("//" + u.Host + u.Path)
	best := ""
	for k := range c.tokens {
		if strings.HasPrefix(at, k) && len(k) > len(best) {
			best = k
		}
	}
	return best
}

// token は、URL u に送るトークン（無ければ空）。鍵が名指すホストと道の下の URL にだけ、https か localhost のときに
func (c Config) token(u *url.URL) (string, error) {
	best := c.tokenKey(u)
	if best == "" || !safe(u) {
		return "", nil
	}
	return c.expand(c.tokens[best], ErrTokenUnset)
}

// Client は、取りに行くクライアント: https から http へ移るリダイレクトを断る。前の URL（署名付きの URL の鍵が入りうる）は、行き先に伝えない
func Client(base *http.Client) *http.Client {
	c := *base
	c.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 {
			return errors.New("too many redirects")
		}
		prev := via[len(via)-1].URL
		if prev.Scheme == "https" && req.URL.Scheme != "https" {
			return fmt.Errorf("refused a redirect from https to %s", req.URL.Scheme)
		}
		req.Header.Del("Referer")
		return nil
	}
	return &c
}

// authorize は、req の行き先に送ってよいトークンだけを付ける（前の行き先の物は外す）
func (c Config) authorize(req *http.Request) error {
	req.Header.Del("Authorization")
	tok, err := c.token(req.URL)
	if err == nil && tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	return err
}

// withheld は、答え res の文に足す、トークンを送らなかった訳（送ったか、鍵が無ければ空）
func (c Config) withheld(res *http.Response) string {
	if u := res.Request.URL; !safe(u) && c.tokenKey(u) != "" {
		return " (the token in .npmrc was not sent: it is sent only over https or to localhost)"
	}
	return ""
}

// get は、URL u を取る（トークンがあれば付ける。リダイレクトのたびに、行き先で選び直す）。max を超えたら ErrTooLarge
func (c Config) get(ctx context.Context, client *http.Client, u, accept string, max int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, CleanError(err)
	}
	if accept != "" {
		req.Header.Set("Accept", accept)
	}
	if err := c.authorize(req); err != nil {
		return nil, err
	}
	hc := Client(client)
	check := hc.CheckRedirect
	hc.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if err := check(req, via); err != nil {
			return err
		}
		return c.authorize(req)
	}
	res, err := hc.Do(req)
	if err != nil {
		return nil, CleanError(err)
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w%s", ErrNotFound, c.withheld(res))
	}
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s answered %s%s", res.Request.URL.Host, res.Status, c.withheld(res))
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > max {
		return nil, ErrTooLarge
	}
	return body, nil
}

// maxPackument は、版の表の大きさの上限
const maxPackument = 32 << 20

// packument は、レジストリが答えるパッケージの版の表（入れるのに要る所だけ）
type packument struct {
	DistTags map[string]string `json:"dist-tags"`
	Versions map[string]struct {
		Dist struct {
			Tarball   string `json:"tarball"`
			Integrity string `json:"integrity"`
		} `json:"dist"`
	} `json:"versions"`
}

// checkRegistry は、レジストリの URL raw を使ってよいか。断る文に、元の文字（鍵が入りうる）は出さない
func checkRegistry(raw string) error {
	u, err := url.Parse(raw)
	switch {
	case err != nil || u.Host == "" || u.Scheme != "http" && u.Scheme != "https":
		return ErrRegistryURL
	case u.User != nil:
		return ErrRegistryUser
	case strings.ContainsAny(raw, "?#"):
		return ErrRegistryURL
	}
	return nil
}

func (c Config) packument(ctx context.Context, client *http.Client, name string) (*packument, string, error) {
	reg, err := c.Registry(name)
	if err != nil {
		return nil, "", err
	}
	if err := checkRegistry(reg); err != nil {
		return nil, reg, err
	}
	body, err := c.get(ctx, client, reg+strings.Replace(name, "/", "%2f", 1), "application/vnd.npm.install-v1+json", maxPackument)
	if err != nil {
		return nil, reg, err
	}
	var p packument
	if err := json.Unmarshal(body, &p); err != nil {
		return nil, reg, err
	}
	return &p, reg, nil
}

// Latest は、パッケージ name の一番新しい版（dist-tags.latest）
func (c Config) Latest(ctx context.Context, client *http.Client, name string) (string, error) {
	p, reg, err := c.packument(ctx, client, name)
	if err != nil {
		return "", err
	}
	if v := p.DistTags["latest"]; v != "" {
		return v, nil
	}
	return "", fmt.Errorf("%s has no latest version of %s", shownText(reg), name)
}

// errSpec は、npm の名前と版として読めない文字。鍵の入った URL の打ち違いかもしれないので、元の文字を出さない
var errSpec = errors.New("it is not an npm package name (with a version, a tag or a range after @), nor an http or https URL")

// ParseSpec は、npm の名前と版（@you/hello・@you/hello@1.2.0・hello@^1・hello@next）を、名前と版の指定に分ける
func ParseSpec(spec string) (name, want string, err error) {
	at := strings.LastIndex(spec, "@")
	if at > 0 {
		name, want = spec[:at], spec[at+1:]
	} else {
		name = spec
	}
	if !validName(name) || strings.ContainsAny(want, "/:?#@") {
		return "", "", errSpec
	}
	return name, want, nil
}

var nameShape = regexp.MustCompile(`^(@[a-z0-9][a-z0-9._~-]*/)?[a-z0-9][a-z0-9._~-]*$`)

func validName(n string) bool {
	return len(n) <= 214 && nameShape.MatchString(n)
}

// pick は、版の指定 want（空なら latest。dist-tag・版・範囲）に合う版
func pick(p *packument, want string) (string, bool) {
	if want == "" {
		want = "latest"
	}
	if v, ok := p.DistTags[want]; ok {
		_, has := p.Versions[v]
		return v, has
	}
	if _, ok := p.Versions[want]; ok {
		return want, true
	}
	r, err := semver.NewConstraint(want)
	if err != nil {
		return "", false
	}
	var best *semver.Version
	for s := range p.Versions {
		v, err := semver.NewVersion(s)
		if err != nil || !r.Check(v) {
			continue
		}
		if best == nil || v.GreaterThan(best) {
			best = v
		}
	}
	if best == nil {
		return "", false
	}
	return best.Original(), true
}

// Package は、取ってきて確かめたパッケージ
type Package struct {
	Name     string
	Version  string
	Registry string // 取ったレジストリ（末尾は /）
	Tarball  []byte // tgz
}

// Fetch は、npm の名前と版 spec のパッケージを取り、integrity を確かめる。中身の tgz は max まで
func (c Config) Fetch(ctx context.Context, client *http.Client, spec string, max int64) (*Package, error) {
	name, want, err := ParseSpec(spec)
	if err != nil {
		return nil, err
	}
	p, reg, err := c.packument(ctx, client, name)
	if errors.Is(err, ErrNotFound) {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	if err != nil {
		return nil, err
	}
	v, ok := pick(p, want)
	if !ok {
		return nil, fmt.Errorf("%s@%s: %w", name, want, ErrNotFound)
	}
	dist := p.Versions[v].Dist
	sum, err := sha512Of(dist.Integrity)
	if err != nil {
		return nil, fmt.Errorf("%s@%s: %w", name, v, err)
	}
	if hasHTTPS(reg) && !hasHTTPS(dist.Tarball) {
		return nil, fmt.Errorf("%s@%s: %w", name, v, ErrPlainTarball)
	}
	body, err := c.get(ctx, client, dist.Tarball, "", max)
	if err != nil {
		return nil, err
	}
	got := sha512.Sum512(body)
	if !bytes.Equal(got[:], sum) {
		return nil, fmt.Errorf("%s@%s: %w", name, v, ErrIntegrity)
	}
	return &Package{Name: name, Version: v, Registry: reg, Tarball: body}, nil
}

// sha512Of は、integrity（SRI。空白で区切って並ぶ）の sha512 の値。無ければ ErrIntegrity
func sha512Of(integrity string) ([]byte, error) {
	for _, f := range strings.Fields(integrity) {
		if b64, ok := strings.CutPrefix(f, "sha512-"); ok {
			if sum, err := base64.StdEncoding.DecodeString(b64); err == nil && len(sum) == sha512.Size {
				return sum, nil
			}
		}
	}
	return nil, ErrIntegrity
}
