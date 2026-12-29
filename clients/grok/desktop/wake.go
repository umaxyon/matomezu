package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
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

// WakeNote は、アプリに頼んで起こすプロセスが今いるかの書き留め File（フックは、いない間だけ、AI に watch を勧める）
type WakeNote struct {
	File string
	Home string // 利用者のホームのフォルダ
}

type wakeNoted struct {
	Pid       string    `json:"pid,omitempty"`       // 起こす知らせを待っているプロセス
	Since     time.Time `json:"since,omitzero"`      // Pid が待ち始めた時
	ClosedFor string    `json:"closedFor,omitempty"` // daemon が頼みを知らなかったアプリの版
}

func (r WakeNote) read() (note wakeNoted) {
	if raw, err := os.ReadFile(r.File); err == nil {
		_ = json.Unmarshal(raw, &note)
	}
	return note
}

func (r WakeNote) write(note wakeNoted) error {
	raw, _ := json.Marshal(note)
	// フックが書きかけを読まないよう、置き換える
	part := r.File + ".part"
	if err := os.WriteFile(part, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(part, r.File)
}

// Ready は、動いているアプリが、頼んで起こせる版か
func (r WakeNote) Ready() bool { return r.readyOn(runtime.GOOS) }

func (r WakeNote) readyOn(system string) bool {
	version := daemonVersion(r.Home)
	return wakesOn(system, version) && r.read().ClosedFor != version
}

// Open は、プロセス pid が起こす知らせを待ち始めると書き留める
func (r WakeNote) Open(pid string) error { return r.write(wakeNoted{Pid: pid, Since: time.Now()}) }

// Close は、プロセス pid が待つのをやめたと書き留める（ほかのプロセスが待っていれば、それは残す）。unsupported なら、アプリの版が変わるまで開き直さない
func (r WakeNote) Close(pid string, unsupported bool) error {
	note := r.read()
	if note.Pid == pid {
		note.Pid, note.Since = "", time.Time{}
	}
	if unsupported {
		note.ClosedFor = daemonVersion(r.Home)
	}
	return r.write(note)
}

// Waking は、起こす知らせを待つプロセスが今いるか（alive は、プロセス id が生きているか）と、いれば待ち始めた時
func (r WakeNote) Waking(alive func(pid string) bool) (since time.Time, waking bool) {
	note := r.read()
	return note.Since, note.Pid != "" && alive(note.Pid)
}

const (
	// openListed は、開いている会話を調べるときに読む会話の数（daemon が答える上限。新しく動いた順）
	openListed = 200
	// wakeCallMost は、daemon への 1 回の頼みを待つ上限
	wakeCallMost = 10 * time.Second
	// failMost と failTries は、失敗が続いてアプリに頼むのをやめるまでの時間と、一番少ない回数（アプリの設定を変えると、daemon が替わる間は届かない）
	failMost  = 2 * time.Minute
	failTries = 3
)

// WakeLookEvery は、開いている会話を調べる間隔
const WakeLookEvery = 3 * time.Second

// WakeOpenedWaits は、常駐につながってから、開いている会話を伝え直すまでの間（前のアプリの通り道が切れるまで、常駐は会話を移さない）
var WakeOpenedWaits = []time.Duration{0, WakeLookEvery, WakeLookEvery, WakeLookEvery, WakeLookEvery, WakeLookEvery}

// Wakes は、1 つのアプリの会話を起こす物
type Wakes struct {
	Daemon Daemon
	// Decorate は、文に添える設定（会話の作業フォルダ folders。nil を返したら添えない）
	Decorate func(folders []string) TurnDecoration
	// Again は、起こさずに預けた知らせ w を、流し直すよう常駐に頼む（届かなければ誤り）
	Again func(w aiwire.WakeOut) error
	// Failing は、続けて失敗し始めたときに、その訳を渡して呼ぶ
	Failing func(why error)
	// Closed は、アプリに頼めないと分かったときに 1 度だけ呼ぶ（unsupported は、daemon が頼みを知らなかったか）
	Closed func(unsupported bool, why error)

	mu     sync.Mutex
	held   map[string]aiwire.WakeOut // 開かれるまで起こさずに預けた知らせ（会話ごとに 1 つ。常駐は、預けた物の後ろを流さない）
	looks  failing                   // 一覧の読み取り
	wakes  failing                   // 起こす頼み
	closed bool
}

// failing は、続いている失敗
type failing struct {
	since time.Time
	times int
}

// Done は、アプリに頼めないと分かったか
func (k *Wakes) Done() bool {
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.closed
}

// count は、時刻 now に終えた頼みの結果 err を fails に数え、知らない頼みか、失敗が続いたら、アプリに頼むのをやめる
func (k *Wakes) count(fails *failing, err error, now time.Time) {
	k.mu.Lock()
	if err == nil {
		*fails = failing{}
		k.mu.Unlock()
		return
	}
	fails.times++
	first := fails.times == 1
	if first {
		fails.since = now
	}
	closes := !k.closed && (Unsupported(err) || fails.times >= failTries && now.Sub(fails.since) >= failMost)
	k.closed = k.closed || closes
	k.mu.Unlock()
	if first {
		k.Failing(err)
	}
	if closes {
		k.Closed(Unsupported(err), err)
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
	case err != nil:
		k.count(&k.wakes, err, time.Now())
		return agentio.Failed, false
	case !s.opened():
		k.mu.Lock()
		defer k.mu.Unlock()
		if k.held == nil {
			k.held = map[string]aiwire.WakeOut{}
		}
		k.held[w.Session] = w
		return "", true
	case s.Status == sessionRunning || len(s.Queued) > 0:
		return agentio.Failed, false // 知らせは今のターンの呼び出しで渡る。渡らなければ、常駐がターンの終わりに流し直す
	}
	err = k.Daemon.wake(ctx, s, aiwire.WakeCallText, k.Decorate(s.Workspace.Folders))
	k.count(&k.wakes, err, time.Now())
	if err != nil {
		return agentio.Failed, false
	}
	return agentio.Woken, false
}

// Opened は、アプリが今開いている会話を答える（確かめられなければ空）。預けた知らせの会話が開かれていたら、流し直すよう頼む
func (k *Wakes) Opened() []string {
	ctx, cancel := context.WithTimeout(context.Background(), wakeCallMost)
	defer cancel()
	list, err := k.Daemon.sessions(ctx, map[string]any{"limit": openListed})
	k.count(&k.looks, err, time.Now())
	if err != nil {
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
	waiting := slices.Collect(maps.Values(k.held))
	k.mu.Unlock()
	for _, w := range waiting {
		if !slices.Contains(open, w.Session) {
			// 一覧の数の上限で漏れていることがある
			if s, err := k.Daemon.lookupSession(ctx, w.Session); err != nil || !s.opened() {
				continue
			}
		}
		if k.Again(w) != nil {
			continue // 次に調べたときに頼み直す
		}
		k.mu.Lock()
		if now := k.held[w.Session]; now.Line == w.Line && now.ID == w.ID {
			delete(k.held, w.Session)
		}
		k.mu.Unlock()
	}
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
