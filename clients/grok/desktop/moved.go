package desktop

import (
	"bufio"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// movingFor は、作業フォルダを移すと書き留めてから、新しい会話を待つ長さ（移す前にアプリが利用者の許可を待つことがある）
const movingFor = 10 * time.Minute

// Moving は、会話 From の AI が、作業フォルダを To へ移そうとした事の書き留め。移るとアプリは会話を新しい id で作り直し、前の id をフックに伝えない
type Moving struct {
	From string    `json:"from"`
	To   string    `json:"to"`
	At   time.Time `json:"at"`
}

// movingBeside は、移すツールと並べて呼んだほかのツールのフックが、遅れて来る長さ
const movingBeside = 5 * time.Second

// Stayed は、書き留めた会話が、移らずに続いているか（書き留めたあとで、ほかのツールを使おうとしている）
func (m Moving) Stayed(now time.Time) bool { return now.Sub(m.At) > movingBeside }

// MovesTo は、フックの入力が、会話の作業フォルダを移すアプリのツールなら、行き先のフォルダ（違えば空）
func (in Input) MovesTo() string {
	var args struct {
		RootPath string `json:"rootPath"`
	}
	if in.ToolName != mcpTool+"move_agent_to_root" || json.Unmarshal(in.ToolInput, &args) != nil {
		return ""
	}
	return args.RootPath
}

// MovedFrom は、まだ知らない会話 in が、書き留め movings のどれかの続きなら、前の会話の id。
// 行き先のフォルダで見分けるので、合う物が 1 つに決まらなければ空（古い物も数える。古い方だけが外れて、残った別の会話に決まらないように）
func MovedFrom(in Input, movings []Moving, now time.Time) string {
	fits := slices.DeleteFunc(slices.Clone(movings), func(m Moving) bool { return m.From == in.ConversationID || !in.opens(m.To) })
	if len(fits) != 1 || now.Sub(fits[0].At) > movingFor {
		return ""
	}
	return fits[0].From
}

// opens は、会話がフォルダ folder を開いているか
func (in Input) opens(folder string) bool {
	want := sameFolder(folder)
	return want != "" && slices.ContainsFunc(append([]string{in.Cwd}, in.WorkspaceRoots...), func(f string) bool { return sameFolder(f) == want })
}

// sameFolder は、フォルダの書き方の違い（区切り・大文字と小文字・ドライブの前の /・WSL の共有の名前）をそろえる
func sameFolder(folder string) string {
	f := strings.TrimRight(strings.ToLower(strings.ReplaceAll(folder, `\`, "/")), "/")
	if len(f) > 2 && f[0] == '/' && f[2] == ':' {
		f = f[1:]
	}
	if rest, ok := strings.CutPrefix(f, "//wsl$/"); ok {
		f = "//wsl.localhost/" + rest
	}
	return f
}

// transcriptMost は、会話の記録を読む長さの上限（バイト）
const transcriptMost = 8 << 20

// appDir は、利用者のホームのフォルダ home の下の、アプリが会話の記録を書くフォルダ
func appDir(home string) string { return filepath.Join(home, ".grok", "agent-host-daemon") }

// Transcript は、会話 session の記録のファイル（まだ無ければ空）。アプリは記録を利用者のホームのフォルダ home の .grok の下に書くが、
// フックの transcript_path は .cursor の下だけを探して作られるので、いつも空で来る
func Transcript(home, session string) string {
	files, _ := filepath.Glob(filepath.Join(appDir(home), "projects", "*", "agent-transcripts", session, session+".jsonl"))
	if len(files) != 1 {
		return ""
	}
	return files[0]
}

// JoinLinks は、会話の記録（Transcript の jsonl）にある、matomezu の join の呼び出しの link の並び（古い物から）と、記録に中身があって読めたか。
// ほかの会話の記録を読んだ結果に出てくる link を拾わないよう、この会話の AI の呼び出しの引数だけを見る
func JoinLinks(path string) (links []string, read bool) {
	f, err := os.Open(path)
	if err != nil {
		return nil, false
	}
	defer f.Close()
	lines := bufio.NewReader(io.LimitReader(f, transcriptMost))
	for {
		line, err := lines.ReadString('\n')
		if strings.TrimSpace(line) != "" {
			read = true
		}
		for _, link := range joinLinksOf(line) {
			if !slices.Contains(links, link) {
				links = append(links, link)
			}
		}
		if err != nil {
			return links, read
		}
	}
}

// joinLinksOf は、記録の 1 行にある、matomezu の join の呼び出しの link
func joinLinksOf(line string) (links []string) {
	var turn struct {
		Role    string `json:"role"`
		Message struct {
			Content []struct {
				Type  string `json:"type"`
				Input struct {
					Namespace string `json:"namespace"`
					ToolName  string `json:"toolName"`
					Arguments struct {
						Link string `json:"link"`
					} `json:"arguments"`
				} `json:"input"`
			} `json:"content"`
		} `json:"message"`
	}
	if !strings.Contains(line, `"link"`) || json.Unmarshal([]byte(line), &turn) != nil || turn.Role != "assistant" {
		return nil
	}
	for _, c := range turn.Message.Content {
		if in := c.Input; c.Type == "tool_use" && in.ToolName == "join" && strings.Contains(in.Namespace, "matomezu") && in.Arguments.Link != "" {
			links = append(links, in.Arguments.Link)
		}
	}
	return links
}
