package desktop

// アプリの裏の daemon（会話を動かすプロセス）の口。会話を起こす・名前の変更・クリア・コンパクトを頼むのに使う。
// アプリが公式に約束した口ではないので、頼る所はこのファイルと、つなぎ方の daemon_dial_*.go と、文に添える設定の autoreview.go と、起こす手順の wake.go と、クリアとコンパクトの refresh.go に閉じ、知らない形なら使えないとする。
// 鍵は要らず、利用者本人だけが開ける。形の出どころは、アプリ 3.36.4 の extensions/cursor-agent-host の 9544.js（名前の決め方）と
// daemon.cjs（agent.v1.AgentHostService）と、実物の答え

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

const (
	daemonService = "/agent.v1.AgentHostService/"

	// answerMost は、1 つの答えの大きさの上限
	answerMost = 4 << 20
	// eventMost は、会話の出来事 1 つの大きさの上限（会話の様子を丸ごと持つ出来事がある）
	eventMost = 256 << 20
)

// Daemon は、アプリの裏の daemon につなぐ口
type Daemon struct{ client *http.Client }

// newDaemon は、dial でつなぐ Daemon
func newDaemon(dial func(ctx context.Context) (net.Conn, error)) Daemon {
	var protocols http.Protocols
	protocols.SetUnencryptedHTTP2(true)
	return Daemon{&http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) { return dial(ctx) },
		Protocols:   &protocols,
	}}}
}

// UserDaemon は、利用者のホームのフォルダ home の下の daemon につなぐ口
func UserDaemon(home string) Daemon {
	return newDaemon(func(ctx context.Context) (net.Conn, error) { return dialDaemon(ctx, appDir(home)) })
}

// daemonVersion は、動いている daemon のアプリの版（読めなければ空）
func daemonVersion(home string) string {
	raw, err := os.ReadFile(filepath.Join(appDir(home), "daemon.json"))
	var info struct {
		Version string `json:"cursorVersion"`
	}
	if err != nil || json.Unmarshal(raw, &info) != nil {
		return ""
	}
	return info.Version
}

// provenOn は、実物で確かめた OS と、OS ごとの一番古いアプリの版（メジャー・マイナー・パッチ）
type provenOn map[string][3]int

func (p provenOn) has(system, version string) bool {
	since, ok := p[system]
	return ok && versionSince(version, since)
}

// versionSince は、版 version が since 以上か（読めない形なら偽）
func versionSince(version string, since [3]int) bool {
	parts := strings.Split(version, ".")
	if len(parts) != len(since) {
		return false
	}
	for i, least := range since {
		n, err := strconv.Atoi(parts[i])
		if err != nil || n < least {
			return false
		}
		if n > least {
			return true
		}
	}
	return true
}

var pipeUserOther = regexp.MustCompile(`[^A-Za-z0-9._-]`)

// pipeName は、daemon のフォルダが root の、利用者 user（DOMAIN\ が付いていてもよい）の名前付きパイプの名前（Windows）
func pipeName(root, user string) string {
	user = user[strings.LastIndex(user, `\`)+1:]
	if user = pipeUserOther.ReplaceAllString(user, "_"); user == "" {
		user = "user"
	}
	sum := sha256.Sum256([]byte(strings.ToLower(root)))
	return `\\.\pipe\grok-build-desktop-` + user + "-" + hex.EncodeToString(sum[:])[:12]
}

// DaemonError は、daemon への呼び出し Method の失敗（Code は daemon が答えた失敗の名前。無ければ空）
type DaemonError struct {
	Method string
	Status int
	Code   string
	Detail string
}

func (e *DaemonError) Error() string {
	return fmt.Sprintf("%s: status %d %s %s", e.Method, e.Status, e.Code, e.Detail)
}

// Unsupported は、失敗 err が、daemon がその呼び出しを知らないためか（無い会話の失敗には、同じ 404 でも名前が付く）
func Unsupported(err error) bool {
	var e *DaemonError
	return errors.As(err, &e) && (e.Code == "unimplemented" || e.Status == http.StatusNotFound && e.Code == "")
}

// connectError は、daemon が答える失敗の形
type connectError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (d Daemon) request(ctx context.Context, method, contentType string, body []byte) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://localhost"+daemonService+method, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Connect-Protocol-Version", "1")
	res, err := d.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", method, err)
	}
	if res.StatusCode == http.StatusOK {
		return res, nil
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, answerMost))
	var fail connectError
	_ = json.Unmarshal(raw, &fail)
	return nil, &DaemonError{Method: method, Status: res.StatusCode, Code: fail.Code, Detail: fail.Message}
}

// call は、呼び出し method に body を渡し、答えを out に読む
func (d Daemon) call(ctx context.Context, method string, body, out any) error {
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	res, err := d.request(ctx, method, "application/json", raw)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if raw, err = io.ReadAll(io.LimitReader(res.Body, answerMost)); err != nil {
		return fmt.Errorf("%s: %w", method, err)
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("%s: %w", method, err)
	}
	return nil
}

const (
	sessionIdle    = "AGENT_HOST_SESSION_STATUS_IDLE"
	sessionRunning = "AGENT_HOST_SESSION_STATUS_RUNNING"
)

// daemonSession は、daemon が答える会話の様子
type daemonSession struct {
	ID          string          `json:"sessionId"`
	Title       string          `json:"title"`
	Status      string          `json:"status"`
	LastEventID string          `json:"lastEventId"`
	Model       json.RawMessage `json:"requestedModel"` // 読まずに、頼みにそのまま添える
	Queued      []string        `json:"queuedTurnIds"`  // まだ始まらずに並んでいるターン
	Workspace   struct {
		Folders []string `json:"workspacePaths"`
	} `json:"workspace"`
	Marks struct {
		Archived bool `json:"isArchived"`
	} `json:"marks"`
}

// session は、会話 id の様子（しまった会話も。要る項目の無い答えは、知らない形として失敗にする）
func (d Daemon) session(ctx context.Context, id string) (daemonSession, error) {
	s, err := d.lookupSession(ctx, id)
	if err == nil && (s.Status == "" || !s.opened() || !s.modelKnown()) {
		return daemonSession{}, &DaemonError{Method: "ListSessions", Status: http.StatusOK, Code: "unknown-shape"}
	}
	return s, err
}

// SetSessionTitle は、デスクトップ版の一覧で会話を特定し、異なる題だけを書く。空の題で消す操作はしない。
func (d Daemon) SetSessionTitle(ctx context.Context, id, title string) error {
	if id == "" || strings.TrimSpace(title) == "" {
		return errors.New("missing conversation or title")
	}
	s, err := d.lookupSession(ctx, id)
	if err != nil || s.Title == title {
		return err
	}
	return d.call(ctx, "SetSessionTitle", map[string]string{"sessionId": id, "title": title}, &struct{}{})
}

// lookupSession は一覧のうち指定した会話だけを返す。新しい会話にはまだモデルや出来事がないことがある。
func (d Daemon) lookupSession(ctx context.Context, id string) (daemonSession, error) {
	list, err := d.sessions(ctx, map[string]any{"sessionId": id})
	if err != nil {
		return daemonSession{}, err
	}
	for _, s := range list {
		if s.ID != id {
			continue
		}
		return s, nil
	}
	return daemonSession{}, &DaemonError{Method: "ListSessions", Status: http.StatusOK, Code: "not_found"}
}

// sessions は、どの作業フォルダの会話も（しまった会話も）、絞り込み filter を添えて一覧で読む
func (d Daemon) sessions(ctx context.Context, filter map[string]any) ([]daemonSession, error) {
	filter["allWorkspaces"], filter["includeArchived"] = true, true
	var list struct {
		Sessions []daemonSession `json:"sessions"`
	}
	err := d.call(ctx, "ListSessions", filter, &list)
	return list.Sessions, err
}

// opened は、会話をアプリが開いているか。開いていない会話は、起きてもツールが全部断られるのに、頼みもターンも成功と答える。
// 一度起こすと、断られた会話にも出来事が付いて見分けられなくなる
func (s daemonSession) opened() bool { return s.LastEventID != "" && s.LastEventID != "0" }

func (s daemonSession) modelKnown() bool { return len(s.Model) > 0 && string(s.Model) != "null" }

// userMessage は、利用者の発言の形で text を送り、設定 decoration を添える（nil なら添えない）頼み
func userMessage(id, text string, decoration TurnDecoration) map[string]any {
	ask := map[string]any{"action": map[string]any{"userMessageAction": map[string]any{
		"userMessage": map[string]any{"text": text, "messageId": id},
	}}}
	if decoration != nil {
		ask["requestContextDecoration"] = decoration
	}
	return ask
}

// send は、会話 s に action を送り、そのターンの id を返す
func (d Daemon) send(ctx context.Context, s daemonSession, action map[string]any) (string, error) {
	action["sessionId"] = s.ID
	action["requestedModel"] = s.Model // 添えないと、会話の今のモデルを継がない
	// アプリの送り方と同じ形。turnOptions を添えないと、会話が覚えている設定が消える。hostFiresTurnHooks が無いと、話しかけや stop などのフックが起きない
	action["turnOptions"] = map[string]any{"hostFiresTurnHooks": true}
	var reply struct {
		TurnID string `json:"turnId"`
	}
	if err := d.call(ctx, "SendAction", action, &reply); err != nil {
		return "", err
	}
	if reply.TurnID == "" {
		return "", errors.New("SendAction: no turn id")
	}
	return reply.TurnID, nil
}

// daemonEvent は、会話の出来事のうち、頼みを見届けるのに要る物
type daemonEvent struct {
	ID          string `json:"eventId"`
	TurnStarted *struct {
		TurnID string `json:"turnId"`
	} `json:"turnStarted"`
	Update *struct {
		SummaryCompleted    *summaryCompleted `json:"summaryCompleted"`
		UserMessageAppended *struct {
			UserMessage struct {
				MessageID string `json:"messageId"`
			} `json:"userMessage"`
		} `json:"userMessageAppended"`
	} `json:"interactionUpdate"`
	TurnSettled *struct {
		TurnID  string `json:"turnId"`
		Outcome string `json:"outcome"`
	} `json:"turnSettled"`
	// History は、会話の様子の出来事に添う、履歴が最後に変わった訳と、そのターン
	History *struct {
		Cause  string `json:"cause"`
		TurnID string `json:"turnId"`
	} `json:"historyRevision"`
}

// summaryCompleted は、要約の終わり。Failed は要約できなかった、Fallback は、要約できずに会話を機械的に切り詰めた
type summaryCompleted struct {
	Failed   bool `json:"failed"`
	Fallback bool `json:"fallback"`
}

// follow は、会話 session の、出来事 after より後の出来事を、切れるまで on に渡す（on が偽を返したら終える）。
// 止まっている会話につなぐと、アプリは残っている goal の続きを始めるので、頼みを送ったあとにだけつなぐ
func (d Daemon) follow(ctx context.Context, session, after string, on func(daemonEvent) bool) error {
	const method = "AttachSession"
	raw, err := json.Marshal(map[string]string{"sessionId": session, "lastEventId": after})
	if err != nil {
		return err
	}
	res, err := d.request(ctx, method, "application/connect+json", append(binary.BigEndian.AppendUint32([]byte{0}, uint32(len(raw))), raw...))
	if err != nil {
		return err
	}
	defer res.Body.Close()
	// 流れは、1 バイトの印と 4 バイトの長さと、JSON の並び。印の 2 は終わり
	for head := make([]byte, 5); ; {
		if _, err := io.ReadFull(res.Body, head); err != nil {
			return fmt.Errorf("%s: %w", method, err)
		}
		size := binary.BigEndian.Uint32(head[1:])
		if size > eventMost {
			return &DaemonError{Method: method, Status: res.StatusCode, Code: "too-large"}
		}
		body := make([]byte, size)
		if _, err := io.ReadFull(res.Body, body); err != nil {
			return fmt.Errorf("%s: %w", method, err)
		}
		if head[0]&2 != 0 {
			var end struct {
				Error connectError `json:"error"`
			}
			_ = json.Unmarshal(body, &end)
			return &DaemonError{Method: method, Status: res.StatusCode, Code: end.Error.Code, Detail: end.Error.Message}
		}
		var event daemonEvent
		if err := json.Unmarshal(body, &event); err != nil {
			return fmt.Errorf("%s: %w", method, err)
		}
		if !on(event) {
			return nil
		}
	}
}

// wake は、会話 s に利用者の発言の形で text を送る
func (d Daemon) wake(ctx context.Context, s daemonSession, text string, decoration TurnDecoration) error {
	if !s.modelKnown() {
		return &DaemonError{Method: "ListSessions", Code: "unknown-shape"}
	}
	_, err := d.send(ctx, s, userMessage(newMessageID(), text, decoration))
	return err
}
