package program

import "testing"

func TestPromptShown(t *testing.T) {
	const side = "                                       │  "
	frame := func(prompt, hint string) []string {
		return []string{side + "   ❯ an earlier message", side + "╭────╮", side + "│ ❯" + prompt + "   │", side + "╰──── Grok 4.7 (high) ─╯", side, side[:39], hint, ""}
	}
	windows := func(prompt, hint string) []string {
		return []string{"     > an earlier message", "     Worked for 30s", "  ┌────┐", "  │ >" + prompt + "   │", "  └────┘", "  " + hint}
	}
	cases := []struct {
		name string
		rows []string
		want bool
	}{
		{"idle and empty", frame("", side+"Shift+Tab:mode  │  Ctrl+x:shortcuts   [unified]"), true},
		{"the first screen", frame("", side+"work ▾  Local ▾   [unified]"), true},
		{"a draft", frame(" draft text", side+"Enter:send  │  Alt+Enter:newline  │  Shift+Tab:mode"), false},
		{"a draft on the first screen", frame(" draft text", side+"work ▾  Local ▾   [unified]"), false},
		{"in a turn", frame("", side+"Shift+Tab:mode  │  Ctrl+c:cancel  │  Ctrl+x:shortcuts"), false},
		{"a permission question", []string{side + "┃  3 (●) Yes", side + "2/5:select  │  Tab:next option  │  Ctrl+c:cancel  │  Esc:scrollback"}, false},
		{"idle and empty on Windows", windows("", "Shift+Tab:mode  │  Ctrl+x:shortcuts"), true},
		{"a draft on Windows", windows(" abc", "Enter:send  │  Alt+Enter:newline  │  Shift+Tab:mode  │  Ctrl+x:shortcuts"), false},
		{"in a turn on Windows", windows("", "Shift+Tab:mode  │  Ctrl+c:cancel  │  Ctrl+x:shortcuts"), false},
		{"compacting", append([]string{"     Compacting conversation…", "   ⠹ Compacting…      5.9s ⇣1.01k [stop]"}, frame("", side+"Shift+Tab:mode  │  Ctrl+x:shortcuts   [unified]")...), false},
		{"compacting with a queued text", append([]string{"   ⠹ Compacting…      5.9s ⇣1.01k [stop]", "   ▾ Queued 1", "     #1 hello"}, frame("", "Shift+Tab:mode  │  Ctrl+y:queue  │  Ctrl+x:shortcuts")...), false},
		{"compacting was cancelled", append([]string{"     Compacting conversation…", "     Compaction cancelled."}, frame("", "Shift+Tab:mode  │  Ctrl+x:shortcuts")...), true},
		{"a screen over the conversation", append([]string{"      │  Tab tabs  |  r reload  |  Esc close      │", "      └────┘"}, frame("", "Shift+Tab:mode  │  Ctrl+x:shortcuts")...), false},
		{"a screen over the hints", []string{"      │  Tab switch  |  c copy session ID  |  Esc close   │", "  ╭───└────┘───╮", "  │ ❯          │", "  ╰──── fake ─╯"}, false},
		{"a screen over the prompt", []string{" ╭────│      │────╮", " │ ❯  │      │    │", " ╰────│      │────╯", "      │   ↑/↓ scroll  |  Esc back   │", "      └──────┘"}, false},
		{"a conversation that names the keys", append([]string{"     Press Esc close to leave; Compacting… is shown meanwhile"}, frame("", "Shift+Tab:mode  │  Ctrl+x:shortcuts")...), true},
		{"no prompt", []string{side + "text", side + "Shift+Tab:mode"}, false},
		{"nothing", nil, false},
	}
	for _, c := range cases {
		if got := PromptShown(c.rows); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}
