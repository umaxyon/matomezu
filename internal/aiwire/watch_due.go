package aiwire

// WatchDuePath は、AI が自分で起こす知らせの watch を動かす AI のプログラムのフックが、動かすよう AI に伝えるかを訊く口（POST {"sessionId", "talked"} → WatchDue。talked は、利用者が話しかけたターンの始まりか）
const WatchDuePath = "api/ai/watch-due"

// WatchDue は、WatchDuePath の答え
type WatchDue struct {
	// Due は、参加（要求）中の会話に届く通り道が無く、今伝えるか（通り道が切れたら真。切れたままなら、間をおいてまた、利用者が話しかけたときは毎回、真になる）
	Due bool `json:"due"`
	// Reaches は、会話に届く通り道が今あるか
	Reaches bool `json:"reaches"`
}
