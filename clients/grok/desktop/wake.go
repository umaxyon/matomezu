package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// アプリが立てる MCP の側から、daemon に頼んで会話を起こす。AI が動かす watch（WatchCommand）と違い、裏のシェルが残らないので、アプリの設定の変更を妨げない

// provenWakes は、daemon に頼んで会話を起こせる事を実物で確かめた OS と、一番古いアプリの版
var provenWakes = map[string][3]int{"windows": {3, 36, 16}, "darwin": {3, 36, 4}}

// WakeProven は、この OS で、daemon に頼んで会話を起こせる事を確かめているか
func WakeProven() bool {
	_, ok := provenWakes[runtime.GOOS]
	return ok
}

func wakesOn(system, version string) bool {
	since, ok := provenWakes[system]
	return ok && versionSince(version, since)
}

// WakeRoute は、MCP の側から起こす道が今動いているかの書き置き File（フックは、動いていない間だけ、AI に watch を勧める）
type WakeRoute struct {
	File string
	Home string // 利用者のホームのフォルダ
}

type wakeRouteNote struct {
	Pid       string `json:"pid,omitempty"`       // 起こす知らせを待っているプロセス
	ClosedFor string `json:"closedFor,omitempty"` // daemon が頼みを知らなかったアプリの版
}

func (r WakeRoute) read() (note wakeRouteNote) {
	if raw, err := os.ReadFile(r.File); err == nil {
		_ = json.Unmarshal(raw, &note)
	}
	return note
}

func (r WakeRoute) write(note wakeRouteNote) error {
	raw, _ := json.Marshal(note)
	return os.WriteFile(r.File, raw, 0o600)
}

// Ready は、動いているアプリが、この道で起こせる版か
func (r WakeRoute) Ready() bool {
	version := daemonVersion(r.Home)
	return wakesOn(runtime.GOOS, version) && r.read().ClosedFor != version
}

// Open は、プロセス pid が起こす知らせを待ち始めると書き置く
func (r WakeRoute) Open(pid string) error { return r.write(wakeRouteNote{Pid: pid}) }

// Close は、待つのをやめたと書き置く。unsupported なら、アプリの版が変わるまで開き直さない
func (r WakeRoute) Close(unsupported bool) error {
	var note wakeRouteNote
	if unsupported {
		note.ClosedFor = daemonVersion(r.Home)
	}
	return r.write(note)
}

// Running は、起こす知らせを待つプロセスが今いるか（alive は、プロセス id が生きているか）
func (r WakeRoute) Running(alive func(pid string) bool) bool {
	pid := r.read().Pid
	return pid != "" && alive(pid)
}

const (
	// openListed は、開いている会話を調べるときに読む会話の数（daemon が答える上限。新しく動いた順）
	openListed = 200
	// wakeCallMost は、daemon への 1 回の頼みを待つ上限
	wakeCallMost = 10 * time.Second
	// wakeLost は、続けてこの回数だけ daemon に届かなければ、この道をやめる
	wakeLost = 40
)

// WakeLookEvery は、開いている会話を調べる間隔
const WakeLookEvery = 3 * time.Second

// WakeOpenedWaits は、常駐につながってから、開いている会話を伝え直すまでの間（前のアプリの通り道が切れるまで、常駐は会話を移さない）
var WakeOpenedWaits = []time.Duration{0, WakeLookEvery, WakeLookEvery, WakeLookEvery, WakeLookEvery, WakeLookEvery}

// opened は、会話をアプリが開いているか。開いていない会話は、起きてもツールが全部断られるのに、頼みもターンも成功と答える。
// 一度起こすと、断られた会話にも出来事が付いて見分けられなくなる
func (s daemonSession) opened() bool { return s.LastEventID != "" && s.LastEventID != "0" }

// Wakes は、1 つのアプリの会話を起こす物
type Wakes struct {
	Daemon Daemon
	// Decorate は、文に添える設定（会話の作業フォルダ folders。nil を返したら添えない）
	Decorate func(folders []string) TurnDecoration
	// Again は、起こさずに預けた知らせ w を、流し直すよう常駐に頼む
	Again func(w aiwire.WakeOut)
	// Closed は、この道が使えないと分かったときに 1 度だけ呼ぶ（unsupported は、daemon が頼みを知らなかったか）
	Closed func(unsupported bool, why error)

	mu     sync.Mutex
	held   map[string]*heldWake // 開かれるまで起こさずに預けた知らせ（会話ごとに 1 つ。常駐は、預けた物の後ろを流さない）
	sent   map[string]string    // 会話ごとの、最後に起こしたターン
	lost   int
	closed bool
}

// heldWake は、預けた知らせ
type heldWake struct {
	aiwire.WakeOut
	looked bool // 預けたあとに 1 度調べた。それまでは流し直しを頼まない（預けたという答えより先に、常駐に着くことがある）
}

// Connected は、常駐につなぎ直したときに呼ぶ（預けた知らせは、常駐が流し直す）
func (k *Wakes) Connected() {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.held = nil
}

// Done は、この道が使えないと分かったか
func (k *Wakes) Done() bool {
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.closed
}

func (k *Wakes) close(unsupported bool, why error) {
	k.mu.Lock()
	was := k.closed
	k.closed = true
	k.mu.Unlock()
	if !was {
		k.Closed(unsupported, why)
	}
}

// Deliver は、知らせ w の会話を起こす（中身は、AI の次の呼び出しの結果で渡る）。held なら、会話が開かれるまで預けた
func (k *Wakes) Deliver(w aiwire.WakeOut) (result agentio.Result, held bool) {
	ctx, cancel := context.WithTimeout(context.Background(), wakeCallMost)
	defer cancel()
	s, err := k.Daemon.lookupSession(ctx, w.Session)
	var fail *DaemonError
	switch {
	case errors.As(err, &fail) && fail.Code == "not_found":
		return agentio.Absent, false
	case Unsupported(err):
		k.close(true, err)
		return agentio.Failed, false
	case err != nil:
		return agentio.Failed, false
	case !s.opened():
		k.mu.Lock()
		defer k.mu.Unlock()
		if k.held == nil {
			k.held = map[string]*heldWake{}
		}
		k.held[w.Session] = &heldWake{WakeOut: w}
		return "", true
	}
	k.mu.Lock()
	waiting := slices.Contains(s.Queued, k.sent[w.Session])
	k.mu.Unlock()
	if waiting {
		return agentio.Woken, false // 前に起こしたターンがまだ始まっていない。そのターンが一緒に読む
	}
	turn, err := k.Daemon.wake(ctx, s, aiwire.WakeCallText, k.Decorate(s.Workspace.Folders))
	if err != nil {
		if Unsupported(err) {
			k.close(true, err)
		}
		return agentio.Failed, false
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.sent == nil {
		k.sent = map[string]string{}
	}
	k.sent[w.Session] = turn
	return agentio.Woken, false
}

// Opened は、アプリが今開いている会話を答える（確かめられなければ空）。預けた知らせの会話が開かれていたら、流し直すよう頼む
func (k *Wakes) Opened() []string {
	ctx, cancel := context.WithTimeout(context.Background(), wakeCallMost)
	defer cancel()
	list, err := k.Daemon.sessions(ctx, map[string]any{"limit": openListed})
	k.mu.Lock()
	if err == nil {
		k.lost = 0
	} else {
		k.lost++
	}
	lost := k.lost >= wakeLost
	k.mu.Unlock()
	if err != nil {
		if Unsupported(err) || lost {
			k.close(Unsupported(err), err)
		}
		return nil
	}
	var open []string
	for _, s := range list {
		if s.opened() {
			open = append(open, s.ID)
		}
	}
	slices.Sort(open)
	k.release(ctx, open)
	return open
}

func (k *Wakes) release(ctx context.Context, open []string) {
	k.mu.Lock()
	var waiting []*heldWake
	for _, w := range k.held {
		if w.looked {
			waiting = append(waiting, w)
		}
		w.looked = true
	}
	k.mu.Unlock()
	for _, w := range waiting {
		if !slices.Contains(open, w.Session) {
			// 一覧の数の上限で漏れていることがある
			if s, err := k.Daemon.lookupSession(ctx, w.Session); err != nil || !s.opened() {
				continue
			}
		}
		k.mu.Lock()
		same := k.held[w.Session] == w
		if same {
			delete(k.held, w.Session)
		}
		k.mu.Unlock()
		if same {
			k.Again(w.WakeOut)
		}
	}
}

// wake は、会話 s に利用者の発言の形で text を送り、そのターンの id を返す。会話が動いていれば、daemon がそのターンのあとで始める
func (d Daemon) wake(ctx context.Context, s daemonSession, text string, decoration TurnDecoration) (string, error) {
	if len(s.Model) == 0 || string(s.Model) == "null" {
		return "", &DaemonError{Method: "ListSessions", Code: "unknown-shape"}
	}
	action := map[string]any{"action": userMessage(text)}
	if decoration != nil {
		action["requestContextDecoration"] = decoration
	}
	return d.send(ctx, s, action)
}

// WakeDecoration は、起こす文に添える設定。会話の作業フォルダ folders に許可のファイルがあれば、置き換えるとその指示が消えるので添えない
func WakeDecoration(home, appData string, folders []string) TurnDecoration {
	for _, folder := range folders {
		if strings.Contains(folder, "://") {
			return nil
		}
		if _, err := os.Stat(filepath.Join(folder, ".cursor", "permissions.json")); !errors.Is(err, fs.ErrNotExist) {
			return nil
		}
	}
	return AutoReviewDecoration(home, appData)
}
