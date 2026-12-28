package program

// AI のコンテキストの大きさ: Claude Code の会話の記録（transcript の jsonl）から、今のコンテキストの量と、AI の側の上限（自動で縮める所、無ければモデルの上限）を読む。
// 会話の記録の形・設定の項目の読み方は Claude Code が公式に約束した物ではないので、頼る所はこのファイルの名前の付いた関数に閉じ、根拠を書く

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/clients/agentio"
	"github.com/umaxyon/matomezu/internal/aiwire"
)

// ReadContextUse は、会話の記録 transcript と、プロジェクトのフォルダ project（設定を重ねる所）、設定のフォルダ configDir、環境変数を引く getenv から、
// 今のコンテキストの量と上限を読む。量が分からなければ agenthook.NoContextUse（圧縮の境目のあとなど）
func ReadContextUse(transcript, project, configDir string, getenv func(string) string) aiwire.ContextUse {
	last, ok := lastTurnUsage(transcript)
	if !ok {
		return agenthook.NoContextUse
	}
	scale, _ := ModelLimit(last.model)
	if window, ok := AutoCompactWindow(last.model, project, configDir, getenv); ok {
		scale = window
	}
	return agenthook.WithScale(last.used, scale)
}

// ConfigDir は、Claude Code の設定のフォルダ（CLAUDE_CONFIG_DIR、無ければ ~/.claude。分からなければ空）
func ConfigDir() string {
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		return dir
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".claude")
}

// turnUsage は、会話の記録の最後の AI の返答の、モデルと今のコンテキストの量
type turnUsage struct {
	model string
	used  int64
}

// transcriptLine は、会話の記録の 1 行のうち読む所
type transcriptLine struct {
	Type        string `json:"type"`
	Subtype     string `json:"subtype"`
	IsSidechain bool   `json:"isSidechain"`
	Message     struct {
		Model string     `json:"model"`
		Usage tokenUsage `json:"usage"`
	} `json:"message"`
}

// tokenUsage は、返答の usage のうち読む所（iterations は 1 回の返答の中の呼び出しごと）
type tokenUsage struct {
	tokenCounts
	Iterations []struct {
		Type string `json:"type"`
		tokenCounts
	} `json:"iterations"`
}

type tokenCounts struct {
	Input         int64 `json:"input_tokens"`
	CacheCreation int64 `json:"cache_creation_input_tokens"`
	CacheRead     int64 `json:"cache_read_input_tokens"`
}

func (c tokenCounts) sum() int64 { return c.Input + c.CacheCreation + c.CacheRead }

// syntheticModel は、Claude Code が API を呼ばずに会話の記録に書く返答（断りの文など）のモデルの名前。usage を持たないので飛ばす。
// 出どころは Claude Code 2.1.332 の実行ファイル（"No response requested." と並ぶ "<synthetic>"）と、実物の記録で見た形
const syntheticModel = "<synthetic>"

// lastTurnUsage は、会話の記録 path を後ろから読み、最後の AI の返答のモデルと今のコンテキストの量を返す。
// 読むのは、sidechain（サブエージェント）でない type assistant の行（モデルが <synthetic> の物は飛ばす）。その行より後に圧縮の境目があれば読めない。
// 書きかけの最後の行（改行で終わっていない物）は読まない
func lastTurnUsage(path string) (turnUsage, bool) {
	var usage turnUsage
	verdict := lineSkip
	agentio.ScanBackward(path, func(line []byte) bool {
		usage, verdict = judgeLine(line)
		return verdict != lineSkip
	})
	return usage, verdict == lineUsage
}

// lineVerdict は、会話の記録の 1 行を後ろから読んだときの扱い
type lineVerdict int

const (
	lineSkip       lineVerdict = iota // 読み飛ばす
	lineUsage                         // 最後の AI の返答（量が読めた）
	lineUnreadable                    // ここで止める（圧縮の境目、または量の読めない返答）
)

// judgeLine は、会話の記録の 1 行 line を後ろから読んだときの扱い。文字の照らしは JSON を読むかの篩だけにし（ツールの結果の中にも同じ文字が出る）、
// 決めるのは上の段の type・subtype・isSidechain。isSidechain が真の行は、サブエージェントの会話（メインの会話のコンテキストに入らない）なので飛ばす（実物の記録で見た形）
func judgeLine(line []byte) (turnUsage, lineVerdict) {
	if !bytes.Contains(line, []byte(`"assistant"`)) && !bytes.Contains(line, []byte(compactBoundary)) {
		return turnUsage{}, lineSkip
	}
	var l transcriptLine
	if json.Unmarshal(line, &l) != nil || l.IsSidechain {
		return turnUsage{}, lineSkip
	}
	if isCompactBoundary(l) {
		return turnUsage{}, lineUnreadable
	}
	if l.Type != "assistant" || l.Message.Model == "" || l.Message.Model == syntheticModel {
		return turnUsage{}, lineSkip
	}
	used, ok := contextTokens(l.Message.Usage)
	if !ok {
		return turnUsage{}, lineUnreadable
	}
	return turnUsage{model: l.Message.Model, used: used}, lineUsage
}

// compactBoundary は、Claude Code が会話を縮めたところに書く行（type system）の subtype
const compactBoundary = "compact_boundary"

// isCompactBoundary は、会話の記録の行が、会話を縮めた境目か（type system・subtype compact_boundary。compactMetadata に縮める前の量などを持つ。
// 境目のあとの最初の返答までは、今の量が記録に無い）
func isCompactBoundary(l transcriptLine) bool {
	return l.Type == "system" && l.Subtype == compactBoundary
}

// contextTokens は、返答の usage から、その返答を作った時点のコンテキストの量を読む。
// iterations があれば、そのうち最後の type message の input + cache_creation + cache_read（advisor などの呼び出しは type が違い、上の段の合計はそれも足すので使わない）。
// iterations が無ければ上の段の同じ 3 つ。iterations に type message が無ければ読めない
func contextTokens(u tokenUsage) (int64, bool) {
	if len(u.Iterations) == 0 {
		return u.sum(), true
	}
	for i := len(u.Iterations) - 1; i >= 0; i-- {
		if u.Iterations[i].Type == "message" {
			return u.Iterations[i].sum(), true
		}
	}
	return 0, false
}

const (
	window200k = 200_000
	window1m   = 1_000_000
)

var (
	// modelShape は claude-<種類>-<大>[-<小>][-<日付>] のモデルの名前（例: claude-opus-5-5・claude-sonnet-4-5-20250929・claude-opus-4-20250514）
	modelShape = regexp.MustCompile(`^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$`)
	// oldModelShape は claude-<大>[-<小>]-<種類> の古い形のモデルの名前（例: claude-3-7-sonnet-20250219）
	oldModelShape = regexp.MustCompile(`^claude-\d+(?:-\d)?-(opus|sonnet|haiku)(?:-\d{8})?$`)
)

// oneMillionSuffix は、モデルの名前に付けて 1M のコンテキストで使う印
const oneMillionSuffix = "[1m]"

// ModelLimit は、モデル model のコンテキストの上限（トークン）。Claude Code の説明（code.claude.com の model-config）による:
// Fable・Sonnet 5 以降・Haiku 5.5 以降・Opus 4.7 以降は 1M、Opus 4.6・Sonnet 4.6 とそれより前は 200k（名前に [1m] が付けば 1M）。表に無いモデルは分からない
func ModelLimit(model string) (int64, bool) {
	name, oneMillion := strings.CutSuffix(strings.ToLower(model), oneMillionSuffix)
	if oldModelShape.MatchString(name) {
		return pick(oneMillion, window200k), true
	}
	m := modelShape.FindStringSubmatch(name)
	if m == nil {
		return 0, false
	}
	major, _ := strconv.Atoi(m[2])
	minor := 0
	if m[3] != "" {
		minor, _ = strconv.Atoi(m[3])
	}
	at := func(maj, min int) bool { return major > maj || (major == maj && minor >= min) }
	switch m[1] {
	case "fable":
		return window1m, true
	case "sonnet":
		if at(5, 0) {
			return window1m, true
		}
	case "haiku":
		if at(5, 5) {
			return window1m, true
		}
	case "opus":
		if at(4, 7) {
			return window1m, true
		}
	}
	return pick(oneMillion, window200k), true
}

func pick(oneMillion bool, otherwise int64) int64 {
	if oneMillion {
		return window1m
	}
	return otherwise
}

// claudeSettings は、Claude Code の設定のファイル（settings.json）のうち、自動で縮める所の読み方に要る項目
type claudeSettings struct {
	AutoCompactWindow  *int64                   `json:"autoCompactWindow"`
	AutoCompactEnabled *bool                    `json:"autoCompactEnabled"`
	ModelSettings      map[string]modelSettings `json:"modelSettings"`
	Env                map[string]string        `json:"env"`
}

type modelSettings struct {
	AutoCompactWindow *int64 `json:"autoCompactWindow"`
}

// compactSwitches は、自動の会話のコンパクトを切る環境変数（manualCompactSwitch は手の会話のコンパクトも切る）。
// 出どころは Claude Code 2.1.332 の実行ファイルの説明（autoCompactEnabled setting + DISABLE_AUTO_COMPACT / DISABLE_COMPACT env; DISABLE_COMPACT also disables manual /compact）
var compactSwitches = []string{"DISABLE_AUTO_COMPACT", manualCompactSwitch}

// manualCompactSwitch は、手の会話のコンパクト（/compact）も切る環境変数
const manualCompactSwitch = "DISABLE_COMPACT"

// CompactDisabled は、Claude Code の手の会話のコンパクト（/compact）が切られているか（環境変数 DISABLE_COMPACT。設定の env も AutoCompactWindow と同じ順で見る）
func CompactDisabled(project, configDir string, getenv func(string) string) bool {
	if switchedOn(getenv(manualCompactSwitch)) {
		return true
	}
	env := map[string]string{}
	for _, s := range readSettings(project, configDir) {
		for k, v := range s.Env {
			env[k] = v
		}
	}
	return switchedOn(env[manualCompactSwitch])
}

// readSettings は、設定のフォルダ configDir の settings.json、プロジェクト project の .claude/settings.json と .claude/settings.local.json を、後ろが勝つ順に読む（無い・読めない物は飛ばす）
func readSettings(project, configDir string) []claudeSettings {
	var files []string
	if configDir != "" {
		files = append(files, filepath.Join(configDir, "settings.json"))
	}
	if project != "" {
		files = append(files, filepath.Join(project, ".claude", "settings.json"), filepath.Join(project, ".claude", "settings.local.json"))
	}
	var out []claudeSettings
	for _, path := range files {
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		var s claudeSettings
		if json.Unmarshal(data, &s) != nil {
			continue
		}
		out = append(out, s)
	}
	return out
}

// AutoCompactWindow は、モデル model で Claude Code が自動で会話のコンパクトをする所（トークン。設定 autoCompactWindow）。
// 設定は、設定のフォルダ configDir の settings.json、プロジェクト project の .claude/settings.json と .claude/settings.local.json の順に重ね、後ろが勝つ。
// modelSettings のそのモデルの名前の項目に autoCompactWindow があれば、上の段より勝つ。
// 自動の会話のコンパクトが切られている（設定 autoCompactEnabled が false、または環境変数 DISABLE_AUTO_COMPACT・DISABLE_COMPACT。設定の env も見る）か、書かれていなければ無い。
// 出どころ: 重ねる順は Claude Code の設定の説明（利用者・プロジェクト・ローカルの順に後ろが勝つ）。autoCompactWindow・autoCompactEnabled・modelSettings（モデルの名前ごとの設定）の名前は、
// Claude Code 2.1.332 の実行ファイルの設定の型にある。modelSettings のモデルの項目が上の段に勝つのは、同じ実行ファイルの modelSettings の説明（maxEffortLevel を例に replaces it per model）から
func AutoCompactWindow(model, project, configDir string, getenv func(string) string) (int64, bool) {
	var window, modelWindow *int64
	enabled := true
	env := map[string]string{}
	for _, s := range readSettings(project, configDir) {
		if s.AutoCompactWindow != nil {
			window = s.AutoCompactWindow
		}
		if s.AutoCompactEnabled != nil {
			enabled = *s.AutoCompactEnabled
		}
		if m, ok := s.ModelSettings[model]; ok && m.AutoCompactWindow != nil {
			modelWindow = m.AutoCompactWindow
		}
		for k, v := range s.Env {
			env[k] = v
		}
	}
	for _, name := range compactSwitches {
		if switchedOn(getenv(name)) || switchedOn(env[name]) {
			enabled = false
		}
	}
	if !enabled {
		return 0, false
	}
	if modelWindow != nil {
		window = modelWindow
	}
	if window == nil || *window <= 0 {
		return 0, false
	}
	return *window, true
}

// switchedOn は、環境変数の値が入れる側か（空・0・false のほか）
func switchedOn(v string) bool {
	v = strings.ToLower(strings.TrimSpace(v))
	return v != "" && v != "0" && v != "false"
}
