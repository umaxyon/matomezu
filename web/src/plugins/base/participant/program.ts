// AI が名乗ったプログラム名から版を外す
export function aiProgramOf(ai: string) {
  const name = ai.trim().split(/\s/)[0]?.toLowerCase()
  if (name === "claude-code" || name === "claude") return "Claude"
  if (name === "codex-mcp-client" || name === "codex") return "Codex"
  return name || "unknown"
}
