package program

// matomezu のフックの承認: Codex は、プラグインのフォルダ全体の中身の印と、フックごとの宣言の印を、承認した値として設定（~/.codex/config.toml の hooks.state）に覚える。
// 入れ直してどちらかが変わると、利用者が承認し直すまでそのプラグインのフックを動かさない（「plugin contents changed; hook approval required」）。
// 止まると、話しかけのフックが知らせ・付箋を添えられず、matomezu run もターンの始まりを知れない。
// 承認の値は Codex の家（CODEX_HOME）ごとに設定に書かれ、会話は、それを持つ app-server が読んだ値で決める（書いた app-server だけが読み直す）。
// matomezu が代わりに承認するのは、利用者が打った matomezu update と plugin install（と開発のテスター）が、入れた包みと Codex の読む中身が同じときに、利用者に訊いてからだけ

import (
	"encoding/json"
	"io"
	"os"
	"strings"
	"time"
)

// Codex の app-server が答えるフックの承認の様子（hooks/list の trustStatus）
const (
	hookTrusted  = "trusted"
	hookManaged  = "managed"  // 管理者の設定が入れた物（承認は要らない）
	hookModified = "modified" // 承認したあとで変わった
)

// hookStates は、hooks/list の答え list のうち、matomezu のプラグインのフックの、設定の鍵 → 承認の様子と今の印
func hookStates(list []byte) (map[string]hookState, error) {
	var answer struct {
		Data []struct {
			Hooks []struct {
				Key         string `json:"key"`
				PluginID    string `json:"pluginId"`
				TrustStatus string `json:"trustStatus"`
				CurrentHash string `json:"currentHash"`
			} `json:"hooks"`
		} `json:"data"`
	}
	if err := json.Unmarshal(list, &answer); err != nil {
		return nil, err
	}
	states := map[string]hookState{}
	for _, entry := range answer.Data {
		for _, h := range entry.Hooks {
			if h.PluginID == PluginID {
				states[h.Key] = hookState{status: h.TrustStatus, hash: h.CurrentHash}
			}
		}
	}
	return states, nil
}

// hookState は、matomezu のフック 1 つの承認の様子（status）と、今の中身の印（hash。承認するときに書く値）
type hookState struct{ status, hash string }

// runs は、そのフックを Codex が動かすか
func (s hookState) runs() bool { return s.status == hookTrusted || s.status == hookManaged }

// ChangedHooks は、hooks/list の答え list のうち、承認したあとで変わった matomezu のフックで、中身が content（入れた包みの BundleHash）と同じ物の、
// 設定の鍵 → 承認するときに書く値（hooks.state に書く形）。foreign は、変わったフックの中身が包みと違う（入れた物でない物が混ざった）か。
// 一度も承認していない物（untrusted）は入れない（Codex が起動のときに利用者に訊く）
func ChangedHooks(list []byte, content string) (edits map[string]any, foreign bool, err error) {
	states, err := hookStates(list)
	if err != nil {
		return nil, false, err
	}
	edits = map[string]any{}
	for key, s := range states {
		if s.status != hookModified {
			continue
		}
		// 今の印は「宣言の印/中身の印」（Codex の app-server が設定に書くときに 2 つに分ける）
		if _, got, ok := strings.Cut(s.hash, "/"); !ok || got != content {
			foreign = true
			continue
		}
		edits[key] = map[string]string{"trusted_hash": s.hash}
	}
	if foreign {
		return nil, true, nil
	}
	return edits, false, nil
}

// stopped は、動かない matomezu のフックがあるか
func stopped(states map[string]hookState) bool {
	for _, s := range states {
		if !s.runs() {
			return true
		}
	}
	return false
}

// HooksListParams は、今いるフォルダで Codex が読むフックを hooks/list に頼む引数
func HooksListParams() (map[string]any, error) {
	cwd, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	return map[string]any{"cwds": []string{cwd}}, nil
}

// TrustParams は、ChangedHooks の edits を承認したと設定に書く config/batchWrite の引数（Codex の TUI の /hooks と同じ書き方。
// 書いた app-server は、持っている会話の設定を読み直す）
func TrustParams(edits map[string]any) map[string]any {
	return map[string]any{
		"edits":            []map[string]any{{"keyPath": "hooks.state", "value": edits, "mergeStrategy": "upsert"}},
		"reloadUserConfig": true,
	}
}

// Request は、Codex の app-server を立てて、頼み method を 1 つ送り、答えの result を返す（会話を持つ app-server につなげないとき）。limit は打ち切るまで（0 は既定）
func Request(executable string, diagnostics io.Writer, limit time.Duration, method string, params any) (result []byte, err error) {
	err = withAppServer(appServer{executable: executable, diagnostics: diagnostics, limit: limit}, func(call appServerCall) error {
		result, err = call(method, params)
		return err
	})
	return result, err
}

// HooksStopped は、hooks/list の答え lists のどれかで、Codex が動かさない matomezu のフックがあるか（読めない物は数えない）
func HooksStopped(lists ...[]byte) bool {
	for _, list := range lists {
		if states, err := hookStates(list); err == nil && stopped(states) {
			return true
		}
	}
	return false
}

// matomezu update と plugin install が、変わったフックについて利用者に出す文
const (
	// AskText は、代わりに承認してよいかを訊く文（端末のときだけ）
	AskText = "Codex stops matomezu's hooks after an update until you trust them again. Trust them now for Codex (the same as /hooks and t in Codex)? [Y/n] "
	// TrustedText は、代わりに承認したこと
	TrustedText = "Codex trusts matomezu's hooks again."
	// ReapproveText は、承認しなかった・できなかったときの直し方
	ReapproveText = "Codex runs matomezu's hooks only after you trust them again: in each open Codex conversation, type /hooks and press t (a new Codex conversation asks when it starts)."
	// ForeignText は、Codex が読むプラグインの中身が、入れた包みと違うので承認しなかったこと（%s は包みのフォルダ）
	ForeignText = "matomezu did not trust its hooks for Codex, because the plugin Codex reads is not the same as the one installed from %s."
)

// StoppedFix は、会話の matomezu のフックが止まっているときに、利用者がそれを直す操作（join の答えに添える文の終わり）
const StoppedFix = "type /hooks in this Codex conversation and press t to trust them all (or restart Codex and choose Trust all and continue)."

// StoppedFixOwnServer は、共有の常駐でない app-server が持つ会話（デスクトップ版など）での StoppedFix（デスクトップ版では /hooks と打てない）
const StoppedFixOwnServer = "in the Codex desktop app, open Plugins → matomezu → Hooks and trust them. Where there is no such screen (such as the VS Code extension), type /hooks in Codex in the terminal and press t."
