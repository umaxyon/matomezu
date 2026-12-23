// Antigravity CLI の接続試験。既定のモデルは SessionStart の modelName で確認する。
import { cpSync, mkdirSync, readdirSync, existsSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

import type { FollowProgram, Lab } from "../tool/programs"
import { lines } from "./records"

export function isolateAgy(lab: Lab) {
  const home = join(lab.dir, "agy-home")
  const root = join(home, ".gemini")
  mkdirSync(home, { mode: 0o700 })
  mkdirSync(join(root, "antigravity-cli"), { recursive: true })
  const plugin = join(root, "config/plugins/matomezu")
  mkdirSync(plugin, { recursive: true })
  for (const name of ["plugin.json", "hooks.json", "mcp_config.json"])
    cpSync(resolve(import.meta.dir, "../../../clients/antigravity", name), join(plugin, name))
  mkdirSync(join(home, ".config/antigravity"), { recursive: true })
  cpSync(join(homedir(), ".config/antigravity/credential-user-scope"), join(home, ".config/antigravity/credential-user-scope"))
  for (const auth of ["antigravity-cli/antigravity-oauth-token-unified", "antigravity-cli/antigravity-oauth-token", "jetski-standalone-oauth-token-unified"])
    if (existsSync(join(homedir(), ".gemini", auth))) cpSync(join(homedir(), ".gemini", auth), join(root, auth))
  const env = { ...lab.env, HOME: home }
  return { ...lab, env }
}

export function agyFiles(dir: string) {
  const root = join(dir, "agy-home/.gemini/antigravity-cli/brain")
  if (!existsSync(root)) return []
  return readdirSync(root).map(id => join(root, id, ".system_generated/logs/transcript_full.jsonl")).filter(f => existsSync(f))
}

export const agyProgram = (model: string): FollowProgram => ({
  name: "agy", model, effort: model.split("-").at(-1)!,
  version: () => Bun.spawnSync(["agy", "--version"]).stdout.toString().trim(),
  command: () => ["matomezu", "run", "agy", "--no-server", "--model", model],
  ready: /\? for shortcuts/,
  transcripts: lab => agyFiles(lab.dir),
  turnEnded: file => {
    const last = lines(file).at(-1)
    return last?.type === "PLANNER_RESPONSE" && last.status === "DONE" && !last.tool_calls?.length
  },
  calls: file => lines(file).flatMap(row => (row.tool_calls ?? []).map((call: {name: string; args: object}) =>
    ({ at: Date.parse(row.created_at), tool: call.name, input: JSON.stringify(call.args) }))),
  says: file => lines(file).filter(row => row.type === "PLANNER_RESPONSE" && row.content)
    .map(row => ({ at: Date.parse(row.created_at), text: row.content })),
})

// 専用の作業フォルダとこの常駐の MCP だけ。設定への永続的な許可やコマンド実行は選ばない。
export function agyKey(screen: string, work: string) {
  if (screen.includes("[Next]") && /choose your color scheme/i.test(screen)) return "Enter"
  if (screen.includes("Terms of Service & Data Use")) {
    if (screen.includes("> [x] Yes, I agree")) return "Enter"
    if (screen.includes("> [ ] Yes, I agree")) return "Down"
    if (screen.includes("[ ] Yes, I agree") && />\s+Previous/.test(screen)) return "Right"
    if (screen.includes("[ ] Yes, I agree") && />\s+Done/.test(screen)) return "Enter"
  }
  if (screen.includes(work) && screen.includes("> Yes, I trust this folder")) return "Enter"
  if (/^matomezu_matomezu\/[a-z_]+\s*$/m.test(screen) && screen.includes("Allow calling this tool?") && screen.includes("> 1. Yes, allow tool call")) return "Enter"
  return ""
}

// 主会話では effort 込み、現行のフックではモデルと effort が別々に届く。
export function agyMatches(requested: string, reported?: string, effort?: string) {
  return !!reported && (effort ? reported + "-" + effort === requested : reported === requested)
}
