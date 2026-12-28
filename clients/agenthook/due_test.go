package agenthook

import (
	"bytes"
	"encoding/json"
	"errors"
	"testing"
)

// serving は、どの path も api で呼ぶ常駐の口（nil なら立っていない）。git は読めない
func serving(api API) Ports { return Ports{API: func(string) API { return api }, Git: noGit} }

// renaming は、serving に、作業名を ADE のワークスペースに書く口を足した物
func renaming(api API, rename func(dir, name string)) Ports {
	p := serving(api)
	p.RenameWorkspace = rename
	return p
}

// answering は、常駐の答え answer を返す API（answer が空なら届かない）
func answering(answer string) API {
	return func([]byte) ([]byte, error) {
		if answer == "" {
			return nil, errors.New("unreachable")
		}
		return []byte(answer), nil
	}
}

// 常駐の答えを、部品に出す 1 行にする。--json ならやり方と文の JSON、でなければ会話のクリアの文だけ（古い mod には会話のコンパクトを出さない）。
// mode を答えない古い常駐の文は会話のクリア。常駐に届かない・頼みが無いなら何も出さない
func TestRefreshDue(t *testing.T) {
	cases := []struct {
		name   string
		answer string
		asJSON bool
		want   string
	}{
		{"clear", `{"mode":"clear","text":"go on"}`, false, "go on\n"},
		{"clear as json", `{"mode":"clear","text":"go on"}`, true, `{"mode":"clear","text":"go on"}` + "\n"},
		{"compact", `{"mode":"compact"}`, false, ""},
		{"compact as json", `{"mode":"compact"}`, true, `{"mode":"compact","text":""}` + "\n"},
		{"an old server answers only the text", `{"text":"go on"}`, true, `{"mode":"clear","text":"go on"}` + "\n"},
		{"nothing due", `{"mode":"","text":""}`, true, ""},
		{"clear without text", `{"mode":"clear","text":""}`, true, ""},
		{"unreachable", "", true, ""},
	}
	for _, c := range cases {
		var out bytes.Buffer
		WriteRefreshDue(&out, serving(answering(c.answer)).RefreshDue("s1"), c.asJSON)
		if out.String() != c.want {
			t.Errorf("%s: %q, want %q", c.name, out.String(), c.want)
		}
	}
}

// 会話のコンパクトのあとの始まり（source compact）でだけ、常駐が答えた文を会話に足す答えを出す。サブエージェントの中・渡す文が無いなら何も出さない
func TestHookCompacted(t *testing.T) {
	cases := []struct {
		name   string
		hook   Input
		answer string
		want   bool
	}{
		{"compact", Input{SessionID: "s1", HookEventName: "SessionStart", Source: "compact"}, `{"text":"joined"}`, true},
		{"startup", Input{SessionID: "s1", HookEventName: "SessionStart", Source: "startup"}, `{"text":"joined"}`, false},
		{"subagent", Input{SessionID: "s1", HookEventName: "SessionStart", Source: "compact", AgentID: "a1"}, `{"text":"joined"}`, false},
		{"nothing to give", Input{SessionID: "s1", HookEventName: "SessionStart", Source: "compact"}, `{"text":""}`, false},
	}
	for _, c := range cases {
		var out bytes.Buffer
		serving(answering(c.answer)).AnswerCompacted(&out, c.hook, 0)
		if !c.want {
			if out.Len() != 0 {
				t.Errorf("%s: %q, want nothing", c.name, out.String())
			}
			continue
		}
		var got struct {
			HookSpecificOutput struct {
				HookEventName     string `json:"hookEventName"`
				AdditionalContext string `json:"additionalContext"`
			} `json:"hookSpecificOutput"`
		}
		if err := json.Unmarshal(out.Bytes(), &got); err != nil || got.HookSpecificOutput.HookEventName != "SessionStart" || got.HookSpecificOutput.AdditionalContext != "joined" {
			t.Errorf("%s: %q %v", c.name, out.String(), err)
		}
	}
}
