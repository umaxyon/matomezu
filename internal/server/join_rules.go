package server

import "net/http"

// aiJoinRules は、参加を頼む AI が参加のたびに読む手順を返す（MCP 公開ツール join_rules。AI ごとの部品の参加の Skill などが読ませる）。
func (o Options) aiJoinRules(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, map[string]string{"rules": joinRules(o.Hub.Command())})
}

// joinRules は参加の手順（command は利用者が端末で打つ matomezu の名前）
func joinRules(command string) string {
	return `# Joining matomezu

1. Request to join only through the matomezu MCP tools provided in the conversation the user asked to connect. Do not start an MCP server yourself. If the tools are unavailable, tell the user and stop. Pass the model name if known or "unknown" otherwise. Pass the workroom only if the user named it or asked to continue a known workroom. Pass the session's name if known.
2. Call the matomezu MCP join tool once for the participation request, with a fresh UUID as link. Keep the UUID in the tool call so the client hook can find it. If asking again from the same conversation (after the user cancelled the request), reuse its link. For workroom-in-use or already-requested (your request is still waiting for the user's answer), tell the user and stop. When the refusal gives steps for the user (such as not-in-matomezu-run or one-shot-run), give the user those steps as they are, and stop.
3. A successful request is awaiting approval unless participation has already been confirmed. Ask the user to approve it on the matomezu screen. If they need to open that screen, tell them to run ` + command + ` open.`
}
