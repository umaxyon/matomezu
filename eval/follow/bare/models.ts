import { localProgram } from "./opencode"
import { agyProgram } from "./antigravity"
import { codexAuto, type FollowProgram, PROGRAMS } from "../tool/programs"

// 実名と従来の呼び名は同じ起動設定・集計単位を参照する。
type Client = "claude" | "codex" | "agy" | "opencode"
const registry: [Client, string, string?][] = [
  ["opencode", localProgram.model, "qwen3-8b"],
  ["agy", "gemini-4-hydrogen-low"],
  ["agy", "gemini-4-hydrogen-high"],
  ["agy", "gemini-helium-high"],
  ["claude", "claude-opus-5-5", "claude-strong"],
  ["claude", "claude-opus-5-6"],
  ["claude", "claude-haiku-5-5", "claude-weak"],
  ["codex", "gpt-6.3-astra", "codex-strong"],
  ["codex", "gpt-6-luna", "codex-weak"],
]

export function configure(client: Client, model: string, effort = "medium") {
  if (client === "opencode") {
    if (model !== localProgram.model) throw new Error("未登録のローカルモデル")
    return { ...localProgram, client, permission: "join + read_folder", capabilities: { join: true, model: true, wake: false, dialog: false, tokens: false } }
  }
  const claude = PROGRAMS.claude as FollowProgram
  const program: FollowProgram = client === "agy" ? agyProgram(model) : client === "codex" ? codexAuto(client, model, effort) : {
    ...claude, model, effort,
    command: lab => claude.command(lab).map((a, i, all) => all[i - 1] === "--model" ? model : all[i - 1] === "--effort" ? effort : a),
  }
  return {
    ...program, client, permission: client === "agy" ? "auto + MCP once" : client === "codex" ? "auto_review" : "auto",
    capabilities: { join: true, model: true, wake: true, dialog: true, tokens: true },
  }
}

export const models = new Map<string, ReturnType<typeof configure>>()
for (const [client, model, alias] of registry) {
  const setting = configure(client, model)
  for (const key of alias ? [model, alias] : [model]) {
    if (models.has(key)) throw new Error("モデル名が重複: " + key)
    models.set(key, setting)
  }
}

models.set("haiku-low", configure("claude", "claude-haiku-5-5", "low"))
models.set("luna-low", configure("codex", "gpt-6-luna", "low"))

export function select(names: string[]) {
  const seen = new Set<ReturnType<typeof configure>>()
  return names.filter(name => {
    const setting = models.get(name)
    if (!setting) throw new Error("未登録のモデル: " + name)
    if (seen.has(setting)) return false
    seen.add(setting)
    return true
  })
}
