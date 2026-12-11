package agentio

// Result は、AI のプログラムに起こす知らせを渡した結果
type Result string

const (
	Delivered Result = "delivered" // 渡せた
	Absent    Result = "absent"    // その AI のプログラムに会話が無い（つながらないときも）
	Failed    Result = "failed"    // つながったのに渡せなかった
)
