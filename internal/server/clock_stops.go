package server

// 時間ごとに常駐が行う計算（アノテーションの期限・停滞・待ち催促）が時間切れになったときの休み: 終わらない物を clockRest の間は計算せず、
// そのあとまた計算する。続けて時間切れになった追加プラグインは warning W049 にする（1 度だけならログだけ）。終わったら忘れる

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

// clockRest は、時間切れになった計算を休ませる長さ
const clockRest = 10 * time.Minute

// clockTask は、時間ごとに行う計算（値は warning W049 に書く、行っている事）
type clockTask string

const (
	clockExpiry     clockTask = "telling which annotations expired"
	clockStalls     clockTask = "telling whether an AI is stalled"
	clockWaitNudges clockTask = "telling what has waited long for the user"
)

// clockKey は、休ませる物: 計算 task の、追加プラグイン plugin の物（空なら、その計算の全部）
type clockKey struct {
	task   clockTask
	plugin string
}

// clockStop は、続けて時間切れになった回数と、次に計算してよい時点
type clockStop struct {
	times int
	until time.Time
}

// clockResting は、時点 now に計算 task で休ませる追加プラグインと、計算の全部を休ませるか（h.mu を持って呼ぶ）
func (h *Hub) clockResting(task clockTask, now time.Time) (plugins []string, all bool) {
	// 休みが明けてから clockRest の間、また時間切れにならなかった物は、最後まで通った回が無くても（ほかの物が止まり続けていても）忘れる
	maps.DeleteFunc(h.clockStops, func(k clockKey, s clockStop) bool { return !now.Before(s.until.Add(clockRest)) })
	for k, s := range h.clockStops {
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

// clockStopped は、時点 now の計算 task の失敗 err が時間切れなら覚えて休ませる（時間切れだったかを返す。h.mu を持って呼ぶ）。
// 追加プラグインごとに休ませる。どの追加プラグインか分からないとき、休ませても終わらないときと、待ち催促は、計算の全部を休ませる
// （待ち催促は、聞かない種類があると、まだ待っている物を答え済みと記すので、分けない）
func (h *Hub) clockStopped(task clockTask, err error, now time.Time) bool {
	if !errors.Is(err, engine.ErrTimedOut) {
		return false
	}
	id := timedOutPlugin(err)
	resting, _ := h.clockResting(task, now)
	h.restClock(clockKey{task, id}, now)
	if id != "" && (task == clockWaitNudges || slices.Contains(resting, id)) {
		h.restClock(clockKey{task, ""}, now)
	}
	return true
}

// restClock は、k の時間切れを 1 回足して、時点 now から休ませる（続いて warning になったら、ログに書く。h.mu を持って呼ぶ）
func (h *Hub) restClock(k clockKey, now time.Time) {
	if h.clockStops == nil {
		h.clockStops = map[clockKey]clockStop{}
	}
	before := h.clockStopLines()
	h.clockStops[k] = clockStop{times: h.clockStops[k].times + 1, until: now.Add(clockRest)}
	for _, l := range h.clockStopLines() {
		if !slices.Contains(before, l) {
			fmt.Fprintln(os.Stderr, "warning:", l)
		}
	}
}

// clockEnded は、時点 now に計算 task が、休ませている物のほかは終わったので、休みの明けた物を忘れる（h.mu を持って呼ぶ）
func (h *Hub) clockEnded(task clockTask, now time.Time) {
	maps.DeleteFunc(h.clockStops, func(k clockKey, s clockStop) bool { return k.task == task && !now.Before(s.until) })
}

// clockStopLines は、時間ごとの計算が続けて時間切れになった追加プラグインの warning W049 の 1 行ずつ（h.mu を持って呼ぶ）
func (h *Hub) clockStopLines() []engine.Warning {
	var keys []clockKey
	for k, s := range h.clockStops {
		if k.plugin != "" && s.times > 1 {
			keys = append(keys, k)
		}
	}
	if len(keys) == 0 {
		return nil
	}
	slices.SortFunc(keys, func(a, b clockKey) int {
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
