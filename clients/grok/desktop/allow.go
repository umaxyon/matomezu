package desktop

import (
	"errors"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/clients/agentio"
)

// matomezu plugin install grok が、利用者に訊いてからアプリの設定に書く、matomezu の MCP 公開ツールを呼ぶ許可。プラグインを外すときに消す

// AllowAsk は、許可を書いてよいかを訊く文（端末のときだけ）
const AllowAsk = "The Grok Build app asks before each call of a matomezu tool. Let it call matomezu's tools without asking (this adds " + AllowTools + " to MCP Allowlist in the app's settings)? [Y/n] "

// QuitToAllowAsk は、許可を書く前に、開いているアプリを終えてもらう文（開いている間に書いた許可は、アプリの次の保存で消える）
const QuitToAllowAsk = "Grok Build is open. Quit it, then press Enter (type s to skip): "

// QuitToForgetAsk は、許可を消す前に、開いているアプリを終えてもらう文
const QuitToForgetAsk = "To remove the permission to call matomezu's tools, quit Grok Build, then press Enter (type s to skip): "

// AllowedText は、許可を書いたこと
const AllowedText = "Grok Build calls matomezu's tools without asking now. Open it again."

// AllowsRemovedText は、許可を消したこと
const AllowsRemovedText = "removed the permission to call matomezu's tools without asking from the Grok Build app"

// AllowsStayText は、許可を消せなかったこと（訳を入れる）
const AllowsStayText = "could not remove the permission to call matomezu's tools from the Grok Build app (%v). Remove the entries that start with " + allowPrefix + " or " + shortAllowPrefix + " from MCP Allowlist in Settings > Agents yourself."

// ErrOpen は、アプリが開いているので、設定を変えなかったこと
var ErrOpen = errors.New("the app is open")

// allowPrefix は、matomezu の MCP 公開ツールを呼ぶ許可の項目の頭。shortAllowPrefix は、確認が続くときに案内する短い名前の頭
const (
	allowPrefix      = "plugin-matomezu-" + shortAllowPrefix
	shortAllowPrefix = "matomezu-app:"
)

func ownAllow(entry string) bool {
	return strings.HasPrefix(entry, allowPrefix) || strings.HasPrefix(entry, shortAllowPrefix)
}

// provenAllows は、アプリの保存ファイル（公開されていない形）に書いた許可が効く事を、実物で確かめた OS
var provenAllows = []string{"darwin"}

// Allowlist は、アプリの画面の MCP Allowlist を持つ保存ファイル。アプリは開いている間、手元の設定で丸ごと書き戻すので、変えるのは閉じている間だけにする
type Allowlist struct {
	list        agentio.JSONList
	permissions string // あれば画面の並びの代わりに使われる、利用者の許可のファイル
}

// Allowlist は、OS system の、アプリの許可の並び（書いた許可が効く事を確かめていない OS では偽）
func (a App) Allowlist(system string) (Allowlist, bool) {
	dir := moltenDir(system, a.Home, "")
	if dir == "" || !slices.Contains(provenAllows, system) {
		return Allowlist{}, false
	}
	return Allowlist{
		list:        agentio.JSONList{Path: filepath.Join(dir, "run-modes.json"), Keys: []string{"mcpAllowlist"}},
		permissions: filepath.Join(a.Home, ".cursor", "permissions.json"),
	}, true
}

// AllowState は、matomezu の許可の様子
type AllowState int

const (
	AllowUnknown AllowState = iota // 画面の並びに書いても効かないか、形が分からない
	AllowNone                      // matomezu の許可が無い
	AllowSome                      // 利用者が一部のツールだけを許している
	AllowAll                       // 全部のツールを許している
)

// State は、matomezu の許可の様子を読む（保存ファイルが無いときに作ると、アプリのほかの設定の初めの値を変えるおそれがあるので、無ければ AllowUnknown）
func (l Allowlist) State() AllowState {
	if !l.consulted() {
		return AllowUnknown
	}
	missing, err := l.list.Missing([]string{AllowTools})
	if err != nil {
		return AllowUnknown
	}
	if len(missing) == 0 {
		return AllowAll
	}
	if some, err := l.list.Has(ownAllow); err != nil || some {
		return AllowSome
	}
	return AllowNone
}

// consulted は、アプリが画面の並びを見て、確認を省くと分かるか
func (l Allowlist) consulted() bool {
	var run struct {
		Mode       string `json:"mode"` // 無ければアプリの既定（yolo_with_sandbox）
		ProtectMCP bool   `json:"mcpToolsProtection"`
	}
	if !readSettings(l.list.Path, &run) || run.ProtectMCP || !slices.Contains([]string{"", "yolo", "yolo_with_sandbox", "smart_auto", "smart_auto_with_sandbox"}, run.Mode) {
		return false
	}
	permissions, err := agentio.ReadJSONObject(l.permissions)
	return err == nil && permissions["mcpAllowlist"] == nil && permissions["approvalMode"] == nil && withoutTeam(filepath.Dir(l.list.Path))
}

// Add は、全部のツールの許可を足す
func (l Allowlist) Add() error { return l.list.Add([]string{AllowTools}) }

// Has は、matomezu の許可があるか（保存ファイルが無ければ偽）
func (l Allowlist) Has() (bool, error) { return l.list.Has(ownAllow) }

// Remove は、matomezu の許可を、利用者が足した物も含めて消す
func (l Allowlist) Remove() error {
	_, err := l.list.Remove(ownAllow)
	return err
}

// Open は、アプリが開いているか（裏の daemon だけが残っているときも開いていると見る。会話が動いていると残り、分からないときは誤り）
func Open() (bool, error) {
	out, err := exec.Command("/bin/ps", "-xo", "comm=").Output()
	if err != nil {
		return false, err
	}
	return openIn(string(out)), nil
}

// openIn は、ps の、実行ファイルの名前の一覧に、アプリか daemon が居るか（Cursor のエディタも実行ファイルの名前が同じなので、アプリのフォルダまで見る）
func openIn(names string) bool {
	return slices.ContainsFunc(strings.Split(names, "\n"), func(line string) bool {
		name := strings.TrimSpace(line)
		return name == "grok-agents" || strings.HasSuffix(name, "/Grok Build.app/Contents/MacOS/Cursor")
	})
}
