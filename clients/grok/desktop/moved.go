package desktop

import (
	"bufio"
	"encoding/json"
	"io"
	"os"
	"slices"
	"strings"
)

// transcriptMost は、会話の記録を読む長さの上限（バイト）
const transcriptMost = 8 << 20

// JoinLinks は、会話の記録（フックの transcript_path の jsonl）にある、matomezu の join の呼び出しの link の並び（古い物から）と、記録に中身があって読めたか。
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
