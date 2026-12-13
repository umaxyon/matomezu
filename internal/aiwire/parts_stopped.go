package aiwire

// PartsStopped は、AI のプログラムが会話の matomezu の部品（フックなど）を、利用者が承認し直すまで止めているときに、AI に届ける文。
// fix は、利用者がそれを直す操作（AI のプログラムごとに、その側が渡す）
func PartsStopped(fix string) string {
	return NoticeHead + "your AI program is not running matomezu's hooks in this conversation, because they are new or changed and wait for the user to trust them: until then matomezu cannot bring its notices and the user's notes into this conversation. Tell the user, in the user's language, what happened and how to fix it: " + fix
}
