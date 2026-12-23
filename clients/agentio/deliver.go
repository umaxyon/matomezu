package agentio

// Result は、AI のプログラムに起こす知らせを渡した結果
type Result string

const (
	Delivered Result = "delivered" // 渡せた
	Absent    Result = "absent"    // その AI のプログラムに会話が無い（つながらないときも）
	Failed    Result = "failed"    // つながったのに渡せなかった
	Woken     Result = "woken"     // 会話を起こせたが、本文は渡していない（本文は、AI の次の呼び出しの結果で渡る）
)
