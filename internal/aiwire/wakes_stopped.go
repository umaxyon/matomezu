package aiwire

import "strings"

// WakesStopped は、起こす知らせを会話に渡す watch が、立て直しても why で終わり続けるときに、AI に届ける文（部品は自分で立て直し続ける）。
// why は終わった訳（プロセスの出した文のことがあるので、1 行にする）、fix は、それでも続かないときに利用者がする操作（AI のプログラムごとに、その側が渡す）
func WakesStopped(why, fix string) string {
	return NoticeHead + "matomezu's notices (such as what the user does on the matomezu screen for you, and messages from other AIs) do not reach this conversation by themselves now: the program that brings them keeps stopping (" + strings.Join(strings.Fields(why), " ") + "). matomezu keeps trying to start it again. Tell the user, in the user's language, what happened, and what to do if this goes on: " + fix
}
