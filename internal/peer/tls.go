package peer

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// ホストどうしの TLS: 両方が自分の鍵の証明書を見せ合う（TLS 1.3 だけ）。証明書の発行者や期限は見ず、相手の公開鍵から決まるホスト id だけで相手を確かめる。
// 確かめは VerifyConnection で行う（VerifyPeerCertificate は、つなぎ直しで省かれることがあるため）

// ServerConfig は、ホストどうしの入口の TLS の設定。相手の証明書は必ず受け取り、どのホスト id を受けるかは包み（Pinned・Unpinned）が決める
func ServerConfig(id *Identity) *tls.Config {
	return &tls.Config{
		MinVersion:             tls.VersionTLS13,
		Certificates:           []tls.Certificate{id.Cert},
		ClientAuth:             tls.RequireAnyClientCert,
		SessionTicketsDisabled: true,
		VerifyConnection: func(cs tls.ConnectionState) error {
			if len(cs.PeerCertificates) == 0 {
				return errNoCert
			}
			return nil
		},
	}
}

// ClientConfig は、ほかのホストの入口へつなぐ TLS の設定。expect が空でなければ、相手のホスト id が expect でなければつながない（鍵の固定）。
// 空なら、どの鍵の相手ともつなぐ（ペアリングの頼みだけ）
func ClientConfig(id *Identity, expect string) *tls.Config {
	return &tls.Config{
		MinVersion:         tls.VersionTLS13,
		Certificates:       []tls.Certificate{id.Cert},
		InsecureSkipVerify: true, // 発行者で確かめないため。相手は下の VerifyConnection でホスト id で確かめる
		VerifyConnection: func(cs tls.ConnectionState) error {
			if len(cs.PeerCertificates) == 0 {
				return errNoCert
			}
			if expect != "" && HostIDOf(cs.PeerCertificates[0]) != expect {
				return ErrKeyMismatch
			}
			return nil
		},
	}
}

var errNoCert = errors.New("peer: no certificate")

// ErrKeyMismatch は、相手の鍵が覚えた鍵と合わないこと
var ErrKeyMismatch = errors.New("peer: the host key does not match")

// Client は、ほかのホストの入口へ頼む HTTP のクライアント（expect は ClientConfig と同じ）。どの頼みにも常駐間通信プロトコルの版 proto を見出し ProtocolHeader で載せ、
// 相手の包みの断り（版が合わない・ペアリングしていない）は、答えでなく error（ProtocolMismatchError・ErrNotPaired）で返す
func Client(id *Identity, expect string, proto int, timeout time.Duration) *http.Client {
	return hostClient(timeout, proto, &http.Transport{
		TLSClientConfig:   ClientConfig(id, expect),
		ForceAttemptHTTP2: true,
		DialContext:       (&net.Dialer{Timeout: timeout}).DialContext,
		IdleConnTimeout:   ClientIdleClose,
	})
}

// hostClient は、base の上でホストへ頼むクライアント（Client と ReverseClient に共通）。リダイレクトは追わず、その答え（3xx）をそのまま返す。
// 頼みを送る番地は、頼んだ側だけが決める
func hostClient(timeout time.Duration, proto int, base http.RoundTripper) *http.Client {
	return &http.Client{
		Timeout:       timeout,
		Transport:     &versioned{proto: proto, base: base},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

// 頼みの済んだ接続を閉じるまでの間。Client は頼むたびに作られて使い回されないので、閉じないと頼みの数だけ接続が残る。
// 入口の側（EntranceIdleClose）を長くして、ふだんは頼み元が先に閉じ、入口は閉じ残し（古い版の相手・中継で片方が消えた物）を閉じる。ほかのパッケージのテストも縮める
var (
	ClientIdleClose   = 30 * time.Second
	EntranceIdleClose = 60 * time.Second
)

// EntranceReadWait は、ほかのマシンから届く入口が、頼み 1 つを本文の終わりまで読むのを待つ上限（少しずつ送る相手に接続を持たせない）。
// 読み終えた頼みには効かないので、長く待って答える頼み（ペアリング・窓への知らせ）は切れない。ほかのパッケージのテストも縮める
var EntranceReadWait = 30 * time.Second

// versioned は、頼みに常駐間通信プロトコルの版を載せ、包みの断りを error にする RoundTripper
type versioned struct {
	proto int
	base  http.RoundTripper
}

func (v *versioned) RoundTrip(req *http.Request) (*http.Response, error) {
	req = req.Clone(req.Context())
	req.Header.Set(ProtocolHeader, strconv.Itoa(v.proto))
	resp, err := v.base.RoundTrip(req)
	if err != nil || (resp.StatusCode != http.StatusConflict && resp.StatusCode != http.StatusForbidden) {
		return resp, err
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, 16<<10))
	resp.Body.Close()
	if err != nil {
		return nil, err
	}
	switch body := strings.TrimSpace(string(b)); {
	case resp.StatusCode == http.StatusConflict && body == protocolMismatch:
		theirs, _ := strconv.Atoi(resp.Header.Get(ProtocolHeader))
		return nil, ProtocolMismatchError{Ours: v.proto, Theirs: theirs}
	case resp.StatusCode == http.StatusForbidden && body == notPaired:
		return nil, ErrNotPaired
	}
	resp.Body = io.NopCloser(bytes.NewReader(b))
	return resp, nil
}

// ProtocolHeader は、頼みと包みの断りに常駐間通信プロトコルの版を載せる見出し
const ProtocolHeader = "Matomezu-Protocol"

// protocolMismatch は、包みが、常駐間通信プロトコルの版の合わない頼みに 409 で返す本文（答えの見出し ProtocolHeader に自分の版）
const protocolMismatch = "protocol-mismatch"

// ProtocolMismatchError は、相手の常駐間通信プロトコルの版がこちらと合わなかったこと（Theirs は相手の版。名乗らなければ 0）
type ProtocolMismatchError struct{ Ours, Theirs int }

func (e ProtocolMismatchError) Error() string {
	return fmt.Sprintf("peer: the host keeps protocol %d, this host keeps %d", e.Theirs, e.Ours)
}

// TheirsNewer は、相手の版のほうが新しいか（こちらを更新すれば合う）
func (e ProtocolMismatchError) TheirsNewer() bool { return e.Theirs > e.Ours }

// ErrNotPaired は、相手が、固定した鍵で確かめた答えで「ペアリングしていない」と答えたこと（受けた側は、自分の側のペアリングを消す）
var ErrNotPaired = errors.New("peer: the host answered that it is not paired")

// Server は、ホストどうしの入口の http.Server（ServeTLS(ln, "", "") で受ける。頼みを送ってきたホストは RequestHost で読む）
func Server(id *Identity, h http.Handler) *http.Server {
	return &http.Server{
		Handler:           h,
		TLSConfig:         ServerConfig(id),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       EntranceReadWait,
		IdleTimeout:       EntranceIdleClose, // 頼みの途中の接続と、Hijack したリバース接続は閉じない
	}
}

// RequestHost は、頼みを送ってきたホストの id（TLS の相手の証明書の公開鍵から決める。頼みの中の申告は読まない）
func RequestHost(r *http.Request) (string, bool) {
	if r.TLS == nil || len(r.TLS.PeerCertificates) == 0 {
		return "", false
	}
	return HostIDOf(r.TLS.PeerCertificates[0]), true
}

// notPaired は、Pinned が、ペアリングしていない相手に 403 で返す本文
const notPaired = "not-paired"

// Pinned は、常駐間通信プロトコルの版が proto で、ペアリングしたホスト（known が true と答えるホスト id）の頼みだけを h に通す包み。
// known には頼みの context を渡す（答えを決めるまで待つ known は、頼みが切れたら戻る）。
// 頼みが切れて戻ったときは、ペアリングしていないと答えず 503 で断る（決めていないので。こちらが閉じたリバース接続の上でも、その答えは相手に届きうる）。
// 版を先に見る（版の違う相手には、ペアリングしていないとも答えない。相手がそれで自分の側を消さないため）
func Pinned(proto int, known func(ctx context.Context, hostID string) bool, h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := RequestHost(r)
		switch {
		case !ok:
			http.Error(w, notPaired, http.StatusForbidden)
		case !sameProtocol(w, r, proto):
		case !known(r.Context(), id):
			if r.Context().Err() != nil {
				http.Error(w, "no answer", http.StatusServiceUnavailable)
				return
			}
			http.Error(w, notPaired, http.StatusForbidden)
		default:
			h(w, r)
		}
	}
}

// Unpinned は、鍵を知らない相手の頼みも h に通す包み（ペアリングの頼みの口だけが使う）。TLS の証明書は必ず要り、常駐間通信プロトコルの版は proto でなければ通さない
func Unpinned(proto int, h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := RequestHost(r); !ok {
			http.Error(w, "no host key", http.StatusForbidden)
			return
		}
		if sameProtocol(w, r, proto) {
			h(w, r)
		}
	}
}

// sameProtocol は、頼み r の常駐間通信プロトコルの版が proto か。違えば（名乗らなくても）409 で断り、答えの見出しに自分の版を載せる
func sameProtocol(w http.ResponseWriter, r *http.Request, proto int) bool {
	if r.Header.Get(ProtocolHeader) == strconv.Itoa(proto) {
		return true
	}
	w.Header().Set(ProtocolHeader, strconv.Itoa(proto))
	http.Error(w, protocolMismatch, http.StatusConflict)
	return false
}
