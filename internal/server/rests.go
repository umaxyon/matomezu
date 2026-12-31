package server

// 常駐が自分で行う計算（アノテーションの期限・停滞・催促・指示・参加の文など）が時間切れになったときの休み: 終わらない物を restTime の間は
// 計算せず、そのあとまた計算する（くり返すと、そのたびに h.mu を持って待たせる）。続けて時間切れになった追加プラグインは warning W049 にする
// （1 度だけならログだけ）。休みが明けて、しばらく時間切れにならなければ忘れる

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/engine"
)

// restTime は、時間切れになった計算を休ませる長さ
const restTime = 10 * time.Minute

// restTask は、休みを分け合う計算（値は warning W049 に書く、行っている事）
type restTask string

const (
	restExpiry       restTask = "telling which annotations expired"
	restStalls       restTask = "telling whether an AI is stalled"
	restWaitNudges   restTask = "telling what has waited long for the user"
	restWork         restTask = "telling what a workroom works on" // 作業の様子・続行催促・マージ催促・会話を空にする頼み・作業机など（どれも同じ関数で作業を読む）
	restWorktree     restTask = "telling AIs that they edit the same worktree"
	restInstructions restTask = "making the instructions a notice carries"
	restBriefing     restTask = "making what an AI is told when it joins"
)

// restKey は、休ませる物: 計算 task の、追加プラグイン plugin の物（空なら、その計算の全部）
type restKey struct {
	task   restTask
	plugin string
}

// restNote は、続けて時間切れになった回数と、次に計算してよい時点
type restNote struct {
	times int
	until time.Time
}

// resting は、時点 now に計算 task で休ませる追加プラグインと、計算の全部を休ませるか（h.mu を持って呼ぶ）
func (h *Hub) resting(task restTask, now time.Time) (plugins []string, all bool) {
	// 休みが明けてから restTime の間、また時間切れにならなかった物は、最後まで通った回が無くても（ほかの物が止まり続けていても）忘れる
	maps.DeleteFunc(h.rests, func(k restKey, s restNote) bool { return !now.Before(s.until.Add(restTime)) })
	for k, s := range h.rests {
		if k.task != task || !now.Before(s.until) {
			continue
		}
		if k.plugin == "" {
			all = true
		} else {
			plugins = append(plugins, k.plugin)
		}
	}
	return plugins, all
}

// restStopped は、時点 now の計算 task の失敗 err が時間切れなら覚えて休ませる（時間切れだったかを返す。h.mu を持って呼ぶ）。
// 期限と停滞は、追加プラグインごとに休ませる（どの追加プラグインか分からないときと、休ませても終わらないときは、計算の全部）。ほかは、
// 一部の種類に聞かないと別の答え（まだ待っている物を答え済み、作業中を空き、など）になるので、いつも計算の全部を休ませる
func (h *Hub) restStopped(task restTask, err error, now time.Time) bool {
	if !errors.Is(err, engine.ErrTimedOut) {
		return false
	}
	id := timedOutPlugin(err)
	plugins, _ := h.resting(task, now)
	h.rest(restKey{task, id}, now)
	if id != "" && (task != restExpiry && task != restStalls || slices.Contains(plugins, id)) {
		h.rest(restKey{task, ""}, now)
	}
	return true
}

// errResting は、時間切れのあとの休みの間なので、計算しなかった事を表す
var errResting = errors.New("the calculation rests after it did not end in time")

// unlessResting は、計算 task の f を行う。休みの間は行わずに errResting を返し、時間切れなら覚えて休ませる。失敗はログに書く
// （休みの間は書かない）ので、呼ぶ側は「分からない」として続ける（h.mu を持って呼ぶ）。
// 同じ task の別の計算が終わっても、時間切れの回数は忘れない（忘れると、終わらない物が warning にならない）
func (h *Hub) unlessResting(task restTask, f func() error) error {
	if _, all := h.resting(task, time.Now()); all {
		return errResting
	}
	err := f()
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s failed %s: %v\n", stamp(), task, err)
		h.restStopped(task, err, time.Now())
	}
	return err
}

// restUntil は、時点 now に失敗した計算 task を、次に試す時点（休んでいるなら明ける時点。時間切れでない失敗なら restTime のあと。h.mu を持って呼ぶ）
func (h *Hub) restUntil(task restTask, now time.Time) time.Time {
	if until := h.rests[restKey{task, ""}].until; now.Before(until) {
		return until
	}
	return now.Add(restTime)
}

// rest は、k の時間切れを 1 回足して、時点 now から休ませる（続いて warning になったら、ログに書く。h.mu を持って呼ぶ）
func (h *Hub) rest(k restKey, now time.Time) {
	if h.rests == nil {
		h.rests = map[restKey]restNote{}
	}
	before := h.restLines()
	h.rests[k] = restNote{times: h.rests[k].times + 1, until: now.Add(restTime)}
	for _, l := range h.restLines() {
		if !slices.Contains(before, l) {
			fmt.Fprintln(os.Stderr, "warning:", l)
		}
	}
}

// restEnded は、時点 now に計算 task が、休ませている物のほかは終わったので、休みの明けた物を忘れる（h.mu を持って呼ぶ）
func (h *Hub) restEnded(task restTask, now time.Time) {
	maps.DeleteFunc(h.rests, func(k restKey, s restNote) bool { return k.task == task && !now.Before(s.until) })
}

// restLines は、計算が続けて時間切れになった追加プラグインの warning W049 の 1 行ずつ（h.mu を持って呼ぶ）
func (h *Hub) restLines() []engine.Warning {
	var keys []restKey
	for k, s := range h.rests {
		if k.plugin != "" && s.times > 1 {
			keys = append(keys, k)
		}
	}
	if len(keys) == 0 {
		return nil
	}
	slices.SortFunc(keys, func(a, b restKey) int {
		return strings.Compare(a.plugin+"\n"+string(a.task), b.plugin+"\n"+string(b.task))
	})
	list := make([]map[string]any, len(keys))
	for i, k := range keys {
		list[i] = map[string]any{"code": "W049", "plugin": k.plugin, "params": map[string]string{"what": string(k.task)}}
	}
	n, err := json.Marshal(list)
	if err == nil {
		var lines []engine.Warning
		if lines, err = h.engine.WarningLines(n); err == nil {
			return lines
		}
	}
	fmt.Fprintln(os.Stderr, "engine: could not write the warnings of the computations that do not end:", err)
	return nil
}
