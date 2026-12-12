package program

// matomezu のフックの承認: Codex は、プラグインのフォルダ全体の中身の印と、フックごとの宣言の印を、承認した値として設定（~/.codex/config.toml の hooks.state）に覚える。
// 入れ直してどちらかが変わると、利用者が承認し直すまでそのプラグインのフックを動かさない（「plugin contents changed; hook approval required」）。
// 止まると、話しかけのフックが知らせ・付箋を添えられず、matomezu run もターンの始まりを知れない。
// 承認の値は Codex の家（CODEX_HOME）ごとで、会話は起動したときに読んだ値を持ち続ける（開いている会話は /hooks で承認し直すか、起動し直す）

import (
	"encoding/json"
	"io"
	"os"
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

// changedHooks は、承認したあとで変わった matomezu のフックの、設定の鍵 → 承認するときに書く値（hooks.state に書く形）。
// 一度も承認していない物（untrusted）は入れない（Codex が起動のときに利用者に訊く）
func changedHooks(states map[string]hookState) map[string]any {
	changed := map[string]any{}
	for key, s := range states {
		if s.status == hookModified {
			changed[key] = map[string]string{"trusted_hash": s.hash}
		}
	}
	return changed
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

// listHooks は、今いるフォルダで Codex が読む、matomezu のフックの承認の様子
func listHooks(call appServerCall) (map[string]hookState, error) {
	cwd, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	list, err := call("hooks/list", map[string]any{"cwds": []string{cwd}})
	if err != nil {
		return nil, err
	}
	return hookStates(list)
}

// TrustChangedHooks は、matomezu のプラグインを入れ直して変わったフックを、Codex の設定に承認したと書く（利用者が打った matomezu update と plugin install だけが呼ぶ）。
// 変わったフックがあったかを返す（あれば、開いている会話は起動したときの承認を持ち続けるので、ReapproveText を出す）
func TrustChangedHooks(executable string, diagnostics io.Writer) (changed bool, err error) {
	err = withAppServer(executable, diagnostics, func(call appServerCall) error {
		states, err := listHooks(call)
		if err != nil {
			return err
		}
		edits := changedHooks(states)
		if changed = len(edits) > 0; !changed {
			return nil
		}
		_, err = call("config/batchWrite", map[string]any{
			"edits":            []map[string]any{{"keyPath": "hooks.state", "value": edits, "mergeStrategy": "upsert"}},
			"reloadUserConfig": true,
		})
		return err
	})
	return changed, err
}

// HooksStopped は、Codex が動かさない matomezu のフックがあるか（分からなければ false）
func HooksStopped(executable string) bool {
	var found bool
	withAppServer(executable, io.Discard, func(call appServerCall) error {
		states, err := listHooks(call)
		found = err == nil && stopped(states)
		return err
	})
	return found
}

// ReapproveText は、開いている Codex の会話で matomezu のフックが止まっているときの直し方（matomezu update と plugin install が利用者に出す）
const ReapproveText = "Codex stops matomezu's hooks in open Codex conversations until you trust them again: in each open Codex conversation, type /hooks and press t (or restart it)."

// StoppedNotice は、join の答えに添える、この会話の matomezu のフックが止まっている事（AI が利用者に、利用者の言語で伝える）
const StoppedNotice = "Codex is not running matomezu's hooks in this conversation, because they are new or changed and wait for the user to trust them: until then matomezu cannot bring its notices and the user's notes into this conversation. " +
	"Tell the user, in the user's language, what happened and how to fix it: type /hooks in this Codex conversation and press t to trust them all (or restart Codex and choose Trust all and continue)."
