package program

// matomezu のフックの承認: Codex は、プラグインのフォルダ全体の中身の印と、フックごとの宣言の印を、承認した値として設定（~/.codex/config.toml の hooks.state）に覚える。
// 入れ直してどちらかが変わると、利用者が承認し直すまでそのプラグインのフックを動かさない（「plugin contents changed; hook approval required」）。
// 止まると、話しかけのフックが知らせ・付箋を添えられず、matomezu run もターンの始まりを知れない。
// 承認の値は Codex の家（CODEX_HOME）ごとに設定に書かれ、会話は、それを持つ app-server が読んだ値で決める（書いた app-server だけが読み直す）。
// matomezu run の Codex（--no-daemon）は自分の中に app-server を持ち、外から頼みを受けないので、開いている会話は承認し直しても止まったままで、/hooks の画面にも承認する物が出ない。
// 閉じて開き直すと、承認の前でも後でも動く（Codex 0.180.0 で確かめた）
// matomezu が代わりに承認するのは、利用者が打った matomezu update と plugin install（と開発のテスター）が、入れた包みと Codex の読む中身が同じときに、利用者に訊いてからだけ

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"time"
)

// Codex の app-server が答えるフックの承認の様子（hooks/list の trustStatus）
const (
	hookTrusted   = "trusted"
	hookManaged   = "managed"   // 管理者の設定が入れた物（承認は要らない）
	hookModified  = "modified"  // 承認したあとで変わった
	hookUntrusted = "untrusted" // 一度も承認していない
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

// stoppedByUpdate は、matomezu のフック states のうち、更新のあと Codex が止めている物: 承認したあとで変わった物と、承認した物に増えた物。
// 承認した物が 1 つも無ければ（入れたばかり）、空（Codex が起動のときに利用者に訊く）
func stoppedByUpdate(states map[string]hookState) map[string]hookState {
	trusted := false
	stopped := map[string]hookState{}
	for key, s := range states {
		switch s.status {
		case hookTrusted:
			trusted = true
		case hookModified:
			trusted = true
			stopped[key] = s
		case hookUntrusted:
			stopped[key] = s
		}
	}
	if !trusted {
		return nil
	}
	return stopped
}

// unapproved は、matomezu のフック states のうち Codex が動かさない物の全部（入れたばかりの物も）。first は、承認した物がまだ 1 つも無いか
func unapproved(states map[string]hookState) (stopped map[string]hookState, first bool) {
	stopped, first = map[string]hookState{}, true
	for key, s := range states {
		if s.status == hookTrusted || s.status == hookModified {
			first = false
		}
		if s.status == hookModified || s.status == hookUntrusted {
			stopped[key] = s
		}
	}
	return stopped, first
}

// ToTrust は、利用者に訊いて代わりに承認する matomezu のフック
type ToTrust struct {
	Edits map[string]any // 設定の鍵 → 承認するときに書く値（hooks.state に書く形）
	// Foreign は、止まっているフックの中身が包みと違う（入れた物でない物が混ざった）か。Edits は空
	Foreign bool
	// First は、まだ一度も承認していないか（入れたばかり）
	First bool
}

// HooksToTrust は、hooks/list の答え list のうち、Codex が承認を待って止めている matomezu のフックで、中身が content（入れた包みの BundleHash）と同じ物。
// updating なら、更新で変わったか増えた物（stoppedByUpdate）だけ
func HooksToTrust(list []byte, content string, updating bool) (ToTrust, error) {
	states, err := hookStates(list)
	if err != nil {
		return ToTrust{}, err
	}
	// 入れた直後に、会話を持つ app-server がまだ新しいプラグインを知らないことがある
	if !updating && len(states) == 0 {
		return ToTrust{First: true}, errors.New("Codex does not list them yet")
	}
	stopped, first := unapproved(states)
	if updating {
		stopped, first = stoppedByUpdate(states), false
	}
	edits := map[string]any{}
	for key, s := range stopped {
		// 今の印は「宣言の印/中身の印」（Codex の app-server が設定に書くときに 2 つに分ける）
		if _, got, ok := strings.Cut(s.hash, "/"); !ok || got != content {
			return ToTrust{Foreign: true, First: first}, nil
		}
		edits[key] = map[string]string{"trusted_hash": s.hash}
	}
	return ToTrust{Edits: edits, First: first}, nil
}

// HooksChanged は、hooks/list の答え list で、更新で変わったか増えたために Codex が止めている matomezu のフック（stoppedByUpdate）があるか
func HooksChanged(list []byte) (bool, error) {
	states, err := hookStates(list)
	if err != nil {
		return false, err
	}
	return len(stoppedByUpdate(states)) > 0, nil
}

// TrustTip は、止まったフックをデスクトップ版で承認する所の名前（文は画面が持つ）
const TrustTip = "codex-desktop-hooks"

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

// TrustParams は、HooksToTrust の Edits を承認したと設定に書く config/batchWrite の引数（Codex の TUI の /hooks と同じ書き方。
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

// matomezu update と plugin install が、止まっているフックについて利用者に出す文
const (
	// AskText は、更新で止まったフックを代わりに承認してよいかを訊く文（端末のときだけ）
	AskText = "Codex does not run the matomezu hooks that an update changed or added until you trust them. Trust them now for Codex? [Y/n] "
	// AskFirstText は、入れたばかりのフックについての AskText
	AskFirstText = "Codex does not run matomezu's hooks until you trust them. Trust them now for Codex? [Y/n] "
	// TrustedFirstText は、入れたばかりのフックを代わりに承認したこと
	TrustedFirstText = "Codex trusts matomezu's hooks now."
	// TrustLaterText は、入れたばかりのフックを承認しなかった・できなかったときに、利用者がする事
	TrustLaterText = "Codex asks about matomezu's hooks when you open it: " + chooseTrustAll + ". In the Codex desktop app, trust them in Plugins → matomezu → Hooks."
	// ForeignText は、Codex が読むプラグインの中身が、入れた包みと違うので承認しなかったこと（%s は包みのフォルダ）
	ForeignText = "matomezu did not trust its hooks for Codex, because the plugin Codex reads is not the same as the one installed from %s."
)

// resumeCommand は、matomezu run で Codex の前の会話を開き直すコマンド（会話の id を足さなければ、会話を選ぶ画面が出る）
const resumeCommand = "matomezu run codex resume"

// trustWhenAsked は、開き直した Codex がフックの承認を訊いたときの答え方（起動の画面の選択肢の名前）
const trustWhenAsked = chooseTrustAll + " if Codex asks about the hooks"

// chooseTrustAll は、フックの承認を訊く Codex の起動の画面で選ぶ物
const chooseTrustAll = "choose \"Trust all and continue\""

// HookTexts は、止まっているフックを訊いて承認するときの文: 訊く文（Ask）、承認したこと（Trusted）、しなかった・できなかったときに利用者がする事（Left）
type HookTexts struct{ Ask, Trusted, Left string }

// TrustTexts は、止まっているフックについての文（first は、入れたばかりで、まだ一度も承認していないか）
func TrustTexts(first bool) HookTexts {
	if first {
		return HookTexts{Ask: AskFirstText, Trusted: TrustedFirstText, Left: TrustLaterText}
	}
	return HookTexts{Ask: AskText, Trusted: TrustedText(), Left: ReapproveText()}
}

// TrustedText は、代わりに承認したことと、開いている会話の直し方
func TrustedText() string {
	return "Codex trusts matomezu's hooks again. If a Codex conversation that is open now shows \"Hook failed\", " + reopenConversation + "."
}

// ReapproveText は、承認しなかった・できなかったときの直し方
func ReapproveText() string {
	return "Codex runs matomezu's hooks only after you trust them again. In each Codex conversation that is open now, " + reopenConversation + ", and " + trustWhenAsked + ". In the Codex desktop app, trust them in Plugins → matomezu → Hooks."
}

// reopenConversation は、開いている会話を開き直す操作
const reopenConversation = "close it and open it again (in the terminal: " + resumeCommand + ")"

// StoppedFix は、共有の app-server か、matomezu run の外の端末の Codex が持つ会話の matomezu のフックが止まっているときに、利用者がそれを直す操作（join の答えに添える文の終わり）
const StoppedFix = "type /hooks in this Codex conversation and press t to trust them all (or restart Codex and choose Trust all and continue)."

// StoppedFixInRun は、matomezu run の中の会話 session の StoppedFix
func StoppedFixInRun(session string) string {
	return "close this Codex, run `" + resumeCommand + " " + session + "` in the terminal, and " + trustWhenAsked + "."
}

// StoppedFixOwnServer は、共有しない app-server が持つ会話（デスクトップ版など）での StoppedFix（デスクトップ版では /hooks と打てない）
const StoppedFixOwnServer = "in the Codex desktop app, open Plugins → matomezu → Hooks and trust them. Where there is no such screen (such as the VS Code extension), type /hooks in Codex in the terminal and press t."
