package server

// プロジェクトのエクスポートとインポートの進み具合と、やめる頼み。進み具合は、HTTP レスポンスの本文に 1 行ずつの JSON で流し、最後の行が答え

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
)

// 進み具合の段（画面が段ごとの文を出す）
const (
	stepReading   = "reading"   // 下見: ファイルを確かめている
	stepChecking  = "checking"  // インポート: 入れる前の確かめ
	stepWriting   = "writing"   // インポート: 書き込み（やめられない）
	stepExporting = "exporting" // エクスポート
)

// archiveWork は、エクスポートとインポートの中の仕事 1 つ
type archiveWork int

const (
	workRead        archiveWork = iota // アーカイブを読む
	workCheck                          // レコードとページを確かめる
	workScope                          // 中身が、元のレコードのアーカイブの範囲と同じかを確かめる
	workPutImages                      // 画像を置き場に置く
	workStore                          // 置き場に書く
	workHold                           // 書いた物を常駐のメモリに当てる
	workGather                         // 書き出す物を集める
	workImagesInUse                    // 書き出す物が指す画像を調べる
	workZipBody                        // zip に文字のデータを書く
	workZipImages                      // zip に画像を書く
)

// archiveSpan は、仕事を進めている間に見せる段と、全体の割合（%）の中での始めと終わり
type archiveSpan struct {
	step     string
	from, to int
}

// 行う事ごとの、仕事の割り当て（空いている割合は、進み具合を知らせられない仕事の分）
var (
	previewSpans = map[archiveWork]archiveSpan{
		workRead: {stepReading, 0, 10}, workCheck: {stepReading, 10, 80}, workScope: {stepReading, 80, 90},
	}
	importSpans = map[archiveWork]archiveSpan{
		workRead: {stepChecking, 0, 5}, workCheck: {stepChecking, 5, 50}, workScope: {stepChecking, 50, 55},
		workPutImages: {stepWriting, 60, 70}, workStore: {stepWriting, 70, 85}, workHold: {stepWriting, 85, 100},
	}
	exportSpans = map[archiveWork]archiveSpan{
		workGather: {stepExporting, 0, 10}, workImagesInUse: {stepExporting, 10, 80}, workZipBody: {stepExporting, 80, 90}, workZipImages: {stepExporting, 90, 100},
	}
)

// archiveStep は、進み具合の 1 行（Percent は、段をまたいだ全体の割合）
type archiveStep struct {
	Step    string `json:"step"`
	Percent int    `json:"percent"`
}

// archiveStop は、1 回のエクスポートかインポートをやめる口
type archiveStop struct {
	mu        sync.Mutex
	cancelled bool
	writes    bool // 書き込みを始めたので、やめられない
}

// cancel は、やめさせる。書き込みを始めた後なら何もせず false
func (s *archiveStop) cancel() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.writes {
		return false
	}
	s.cancelled = true
	return true
}

// archiveStops は、画面が付けたインポートの名前ごとの、やめる口。やめる頼みがインポートより先に届いても、終わった後に届いても、
// 同じ口で答えられるように、新しい方から importStopsMax 個を覚えておく
type archiveStops struct {
	mu    sync.Mutex
	stops map[string]*archiveStop
	order []string
}

const importStopsMax = 100

// named は、インポート name のやめる口（無ければ作る。名前の無いインポートは、名指してやめられない）
func (a *archiveStops) named(name string) *archiveStop {
	if name == "" {
		return &archiveStop{}
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if s := a.stops[name]; s != nil {
		return s
	}
	if a.stops == nil {
		a.stops = map[string]*archiveStop{}
	}
	if len(a.order) >= importStopsMax {
		delete(a.stops, a.order[0])
		a.order = a.order[1:]
	}
	s := &archiveStop{}
	a.stops[name] = s
	a.order = append(a.order, name)
	return s
}

// archiveSteps は、1 回のエクスポートかインポートの進み具合と、やめる口
type archiveSteps struct {
	ctx   context.Context
	spans map[archiveWork]archiveSpan
	stop  *archiveStop
	tell  func(archiveStep) // 変わるたびに呼ぶ（待たせない）
	last  archiveStep
}

// newArchiveSteps は、仕事を spans に割り当て、書き込みを始める前に ctx が終わるか stop でやめさせられるとやめる進み具合。変わるたびに tell を呼ぶ
func newArchiveSteps(ctx context.Context, spans map[archiveWork]archiveSpan, stop *archiveStop, tell func(archiveStep)) *archiveSteps {
	return &archiveSteps{ctx: ctx, spans: spans, stop: stop, tell: tell}
}

// at は、仕事 work の割合 part（0〜1）まで進んだことを知らせる（同じ割合なら知らせない）。やめられていれば refusedArchive
func (s *archiveSteps) at(work archiveWork, part float64) error {
	span := s.spans[work]
	now := archiveStep{span.step, span.from + int(min(max(part, 0), 1)*float64(span.to-span.from))}
	if now != s.last {
		s.last = now
		s.tell(now)
	}
	s.stop.mu.Lock()
	defer s.stop.mu.Unlock()
	if !s.stop.writes && (s.stop.cancelled || s.ctx.Err() != nil) {
		return refusedArchive{archiveCancelled}
	}
	return nil
}

// adder は、仕事 work の total のうち n 済んだことを足していく関数
func (s *archiveSteps) adder(work archiveWork, total int64) func(n int) error {
	var done int64
	return func(n int) error {
		done += int64(n)
		return s.at(work, float64(done)/float64(max(total, 1)))
	}
}

// startWriting は、書き込みを始めてよいか。よければ、この後はやめられない
func (s *archiveSteps) startWriting() bool {
	s.stop.mu.Lock()
	defer s.stop.mu.Unlock()
	if s.stop.cancelled || s.ctx.Err() != nil {
		return false
	}
	s.stop.writes = true
	return true
}

// archiveLines は、進み具合の行を w に流す。知らせる側を待たせないよう、書くのは別の goroutine で、書けない間の古い行は捨てる
type archiveLines struct {
	w    http.ResponseWriter
	next chan archiveStep
	done chan struct{}
}

func newArchiveLines(w http.ResponseWriter) *archiveLines {
	w.Header().Set("Content-Type", octetStream)
	w.Header().Set("Cache-Control", "no-store")
	l := &archiveLines{w: w, next: make(chan archiveStep, 1), done: make(chan struct{})}
	go func() {
		defer close(l.done)
		for step := range l.next {
			l.line(step)
		}
	}()
	return l
}

// tell は、次に流す行を step にする（流し終えていない前の行は捨てる。1 つの goroutine から呼ぶ）
func (l *archiveLines) tell(step archiveStep) {
	select {
	case <-l.next:
	default:
	}
	l.next <- step
}

// end は、残りの進み具合の行を流し終えてから、答えの行 answer を流す（このあと tell は呼べない）
func (l *archiveLines) end(answer map[string]any) {
	close(l.next)
	<-l.done
	l.line(answer)
}

func (l *archiveLines) line(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	_, _ = l.w.Write(append(b, '\n'))
	_ = http.NewResponseController(l.w).Flush()
}
