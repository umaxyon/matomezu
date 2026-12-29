package mcp

import (
	"encoding/json"
	"net/http"

	"github.com/umaxyon/matomezu/internal/aiwire"
)

const (
	panelURI  = "ui://matomezu/panel.html"
	panelShow = "show_matomezu"
	panelSend = "panel_exchange"
)

func panelTools() []map[string]any {
	props := map[string]any{}
	for _, name := range []string{"step", "key", "ticket", "mode", "method", "path", "body", "input"} {
		props[name] = map[string]string{"type": "string"}
	}
	props["serial"] = map[string]any{"type": "integer", "minimum": 1}
	return []map[string]any{
		{"name": panelShow, "description": "When the user asks to open matomezu beside this conversation (matomezu を横に開いて), call once. Reuses the existing panel. Do not open a browser or change settings.", "inputSchema": noArgs, "annotations": map[string]bool{"readOnlyHint": true}, "_meta": map[string]any{"ui": map[string]any{"visibility": []string{"model"}}}},
		{"name": panelSend, "description": "Private communication for the matomezu screen.", "inputSchema": map[string]any{"type": "object", "properties": props, "additionalProperties": false, "required": []string{"step", "key", "serial"}}, "_meta": map[string]any{"ui": map[string]any{"visibility": []string{"app"}}}},
	}
}

func (c *conn) panelCall(in aiwire.PanelCall) (aiwire.PanelResult, bool) {
	h := make(http.Header)
	if in.Session != "" {
		h.Set(aiwire.CallSessionHeader, in.Session)
	}
	raw, _, err := c.api.Post(aiwire.PanelPath, in, h)
	var out aiwire.PanelResult
	if err != nil || json.Unmarshal(raw, &out) != nil {
		return aiwire.PanelResult{}, false
	}
	return out, true
}

func (c *conn) panelResource(req request) (any, *rpcError) {
	resource := map[string]any{"name": "matomezu", "uri": panelURI, "mimeType": "text/html;profile=mcp-app", "_meta": map[string]any{"openai/ui": map[string]any{"preferredDisplayMode": "fullscreen", "availableDisplayModes": []string{"fullscreen", "inline"}}}}
	switch req.Method {
	case "resources/templates/list":
		return map[string]any{"resourceTemplates": []any{}}, nil
	case "resources/list":
		return map[string]any{"resources": []any{resource}}, nil
	}
	var p struct {
		URI string `json:"uri"`
	}
	if json.Unmarshal(req.Params, &p) == nil && p.URI == panelURI {
		if out, ok := c.panelCall(aiwire.PanelCall{Step: "resource"}); ok && out.State == "resource" {
			resource["text"] = out.Body
			return map[string]any{"contents": []any{resource}}, nil
		}
	}
	return nil, &rpcError{-32002, "matomezu panel unavailable"}
}

// panelTool は AI に返す結果と画面のメタ情報を分ける。引数から会話を受け取らない。
// 画面専用の呼び出しでも、AI のターンから届いたものや会話が分からないものは通さない。
func (c *conn) panelTool(name string, meta, args json.RawMessage, own string) (any, *rpcError) {
	refuse := func() (any, *rpcError) { return nil, &rpcError{-32602, "matomezu panel request refused"} }
	var m map[string]json.RawMessage
	if own == "" || own != c.sessionID || json.Unmarshal(meta, &m) != nil {
		return refuse()
	}
	in := aiwire.PanelCall{Step: "show"}
	if name == panelSend {
		if m["x-codex-turn-metadata"] != nil || json.Unmarshal(args, &in) != nil || in.Session != "" {
			return refuse()
		}
		switch in.Step {
		case "sync", "events", "request", "exchange":
		default:
			return refuse()
		}
	}
	in.Session = own
	out, ok := c.panelCall(in)
	if !ok || out.State == "refused" {
		return refuse()
	}
	result := map[string]any{}
	var message string
	if name == panelSend {
		result["_meta"] = map[string]any{"panel": out}
	} else {
		switch out.State {
		case "open":
			message = "Requested the matomezu panel."
			result["_meta"] = map[string]any{"ui": map[string]string{"resourceUri": panelURI}, "ticket": out.Ticket}
		case "unguarded":
 message="Cannot open matomezu. Check that the matomezu PreToolUse hook is enabled and trusted in Codex."
 case "already":
			message = "matomezu is already open. Select its tab if another tab is in front."
		case "revealing":
			message = "Asked the existing matomezu panel to return to the side."
		default:
			message = "Cannot confirm the existing panel state. No new panel was created."
		}
	}
	result["content"] = []map[string]string{{"type": "text", "text": message}}
	return result, nil
}
