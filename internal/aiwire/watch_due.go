package aiwire

import "fmt"

// WatchDuePath は、AI が自分で起こす知らせの watch を動かす AI のプログラムのフックが、動かすよう AI に伝えるかを訊く口（POST {"sessionId"} → WatchDue）
const WatchDuePath = "api/ai/watch-due"

// WatchDue は、WatchDuePath の答え
type WatchDue struct {
	// Due は、参加（要求）中の会話に届く通り道が無く、まだ伝えていないか（通り道が切れるごとに 1 度だけ真）
	Due bool `json:"due"`
	// Reaches は、会話に届く通り道が今あるか
	Reaches bool `json:"reaches"`
}

// 知らせの watch のコマンドが、動かした AI に向けて書く文
const (
	WatchRunningText = "The watch command of this conversation is already running."
	WatchEndsText    = "The watch command ends now: start it again the same way."
)

// StartWatchText は、起こす知らせの watch のコマンド command を、how のとおりに動かすよう AI に伝える文
func StartWatchText(command, how string) string {
	return fmt.Sprintf("matomezu cannot wake this conversation now: its notices wait until your next matomezu call. "+
		"Before you end this turn, start `%s` %s, and leave it running (do not wait for it to end). "+
		"A line it prints means that a notice waits for you.", command, how)
}
