package mcp

import "github.com/umaxyon/matomezu/internal/aiwire"

// partsStopped は、AI のプログラムが会話の matomezu の部品（フックなど）を、入れたばかりか中身が変わったために止めているときに、AI に届ける文（承認し直したあとも、開いていた会話だけが止まったままのことがある）。
// fix は、利用者がそれを直す操作（AI のプログラムごとに、その側が渡す）
func partsStopped(fix string) string {
	return aiwire.NoticeHead + "your AI program is not running matomezu's hooks in this conversation, because they are new or were changed: until this is fixed, matomezu cannot bring its notices and the user's notes into this conversation. Tell the user, in the user's language, what happened and how to fix it: " + fix
}
