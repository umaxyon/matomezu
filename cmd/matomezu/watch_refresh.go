package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// refreshResult は、watch 側がしたリフレッシュの結果
type refreshResult string

const (
	refreshDone      refreshResult = "done"
	refreshFailed    refreshResult = aiwire.WakeFailed
	refreshShortened refreshResult = aiwire.RefreshShortened // 会話を要約できず、AI のプログラムが短く切り詰めた
	refreshOvertaken refreshResult = aiwire.RefreshOvertaken // ほかの文が先に会話に来たので、クリアをやめた
	refreshUnknown   refreshResult = "unknown"               // 済んだか分からない（常駐に知らせない）
)

// refreshRunner は、watch が受けたリフレッシュリクエストを、同じ会話で重ねずに裏で行い、結果を常駐に知らせる
type refreshRunner struct {
	do        func(ctx context.Context, req aiwire.WatchRefresh) refreshResult // 頼みを行う（AI ごと）
	log       func(line string)
	ack       func(s *home.Server, session, mode, result string)
	compacted func(s *home.Server, session string) // 会話のコンパクトが済んだと常駐に知らせる
	mu        sync.Mutex
	inFlight  map[string]bool // 頼みを行っている会話（結果が出るまで）
	running   int             // 行っている頼みの数（結果を知らせ終えるまで）
}

func newRefreshRunner(do func(ctx context.Context, req aiwire.WatchRefresh) refreshResult, log func(line string)) *refreshRunner {
	return &refreshRunner{
		do:        do,
		log:       log,
		ack:       func(s *home.Server, session, mode, result string) { postRefreshAck(s, session, mode, result) },
		compacted: func(s *home.Server, session string) { postCompacted(s, session) },
		inFlight:  map[string]bool{},
	}
}

// handle は、頼み req を裏で始める。同じ会話の頼みをまだしていれば、始めずに失敗と知らせる（黙って捨てると、常駐が済むのを待ち続ける）
func (r *refreshRunner) handle(ctx context.Context, s *home.Server, req aiwire.WatchRefresh) {
	known := req.Mode == aiwire.RefreshClear && req.Text != "" || req.Mode == aiwire.RefreshCompact
	if !known || req.Session == "" {
		return
	}
	r.mu.Lock()
	if r.inFlight[req.Session] {
		r.mu.Unlock()
		r.log(req.Mode + " failed: another refresh of the conversation is in flight")
		go r.ack(s, req.Session, req.Mode, aiwire.WakeFailed) // 常駐に届くまで待つことがあるので、watch の読みを止めない
		return
	}
	r.inFlight[req.Session] = true
	r.running++
	r.mu.Unlock()
	go func() {
		defer func() {
			r.mu.Lock()
			r.running--
			r.mu.Unlock()
		}()
		r.runOne(ctx, s, req)
	}()
}

// busy は、行っている頼みがあるか（結果を知らせ終えるまで）
func (r *refreshRunner) busy() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.running > 0
}

// runOne は、頼み req を行い、うまくいかなかった事と、会話のコンパクトが済んだ事を常駐に知らせる
// （コンパクトは、AI のプログラムのフックが先に知らせていても害は無い。会話に渡し直す文は、フックが渡す）
func (r *refreshRunner) runOne(ctx context.Context, s *home.Server, req aiwire.WatchRefresh) {
	result := r.do(ctx, req)
	// 結果を受けた常駐が、すぐ同じ会話の頼みを流すことがあるので、知らせる前に下ろす
	r.mu.Lock()
	delete(r.inFlight, req.Session)
	r.mu.Unlock()
	switch result {
	case refreshDone:
		if req.Mode == aiwire.RefreshCompact {
			r.compacted(s, req.Session)
		}
	case refreshFailed, refreshShortened, refreshOvertaken:
		r.ack(s, req.Session, req.Mode, string(result))
	}
}

// postCompacted は、会話のセッション session のコンパクトが済んだと常駐 s に知らせ、届いたかを返す
func postCompacted(s *home.Server, session string) bool {
	return session != "" && postTold(s, aiwire.CompactedPath, aiwire.SessionRequest{SessionID: session})
}

// postTold は、watch 側がした事 told を常駐 s の path に送り、届いたか（常駐が答えたか。断られても届いている）を返す
func postTold(s *home.Server, path string, told any) bool {
	if s == nil {
		return false
	}
	b, err := json.Marshal(told)
	if err != nil {
		return false
	}
	res, err := request(s, http.MethodPost, path, b, 10*time.Second, nil)
	if err != nil {
		return false
	}
	res.Body.Close()
	return true
}
