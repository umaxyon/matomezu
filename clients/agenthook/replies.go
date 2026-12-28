package agenthook

// 呼び出しの結果に載せた知らせが、AI に渡ったかを確かめる（ツールの呼び出しの結果の一部だけを AI に渡すことがある AI のプログラムの部品が、ターンの終わりに呼ぶ）

import (
	"encoding/json"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

// ReplyReader は、時点 since から後に呼び出しの結果に載せた知らせの文 texts のうち、会話の記録 transcript で AI に渡っていた物を真にして返す物（その AI の事情）
type ReplyReader func(transcript string, since time.Time, texts []string) []bool

// CheckReplies は、フックのセッションでの呼び出しの結果に載せてまだ確かめていない知らせを常駐に訊き、read で確かめて答える。
// 常駐が立っていない・知らせが無いなら何もしない
func (p Ports) CheckReplies(hook Input, read ReplyReader) {
	due, heard := p.API(aiwire.RepliedNoticesPath), p.API(aiwire.HeardRepliesPath)
	if due == nil || heard == nil || hook.SessionID == "" || hook.TranscriptPath == "" || hook.AgentID != "" {
		return
	}
	body, _ := json.Marshal(aiwire.SessionRequest{SessionID: hook.SessionID})
	got, err := due(body)
	var replied aiwire.RepliedNotices
	if err != nil || json.Unmarshal(got, &replied) != nil || len(replied.Notices) == 0 {
		return
	}
	texts := make([]string, len(replied.Notices))
	for i, n := range replied.Notices {
		texts[i] = n.Text
	}
	answer := aiwire.HeardReplies{SessionID: hook.SessionID, Heard: []string{}, Unheard: []string{}}
	for i, ok := range read(hook.TranscriptPath, replied.Since, texts) {
		if ok {
			answer.Heard = append(answer.Heard, replied.Notices[i].ID)
		} else {
			answer.Unheard = append(answer.Unheard, replied.Notices[i].ID)
		}
	}
	b, _ := json.Marshal(answer)
	_, _ = heard(b)
}
