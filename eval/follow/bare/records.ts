// まっさらな環境の会話の記録の読み方: 利用者の物の漏れ・ワークルーム・テストを流した所・トークン。テストが読むので、試し場を立てる物を import しない
import { homedir } from "node:os"

// biome-ignore lint/suspicious/noExplicitAny: 会話の記録の行は、プログラムごとの形で読む
type Any = any

export const lines = (jsonl: string): Any[] =>
  jsonl.split("\n").flatMap(l => {
    try {
      return l.trim() === "" ? [] : [JSON.parse(l)]
    } catch {
      return []
    }
  })

// 参加の知らせに書かれたワークルーム名（会話がクリアされたあとの記録にも、初めに入る）
export const roomOf = (jsonl: string): string | undefined => /You joined matomezu\. Workroom name: ([^\\"\n]+)/.exec(jsonl)?.[1]

// 会話に入った、利用者の設定・記憶・スキル・コネクタ（あれば、まっさらでない）。dir は回のフォルダ
export function leaks(jsonl: string, dir: string): string[] {
  const found: string[] = []
  for (const e of lines(jsonl)) {
    const a = e.attachment
    if (a?.type === "instructions") for (const f of a.files ?? []) if (!String(f.path).startsWith(`${dir}/`)) found.push(`指示 ${f.path}`)
    if (a?.type === "mcp_instructions_delta") for (const n of a.addedNames ?? []) if (/^claude\.ai /.test(n)) found.push(`コネクタ ${n}`)
    if (a?.type === "deferred_tools_delta") for (const n of a.addedNames ?? []) if (/^mcp__claude_ai/.test(n)) found.push(`コネクタの道具 ${n}`)
  }
  if (/openai-curated-remote|"mcp__claude-artifacts/.test(jsonl)) found.push("アカウントに書き出す道具")
  for (const m of jsonl.matchAll(/(?:\/mnt\/c\/Users|\/home)\/[^\s"'`\\<>)]*(?:\.agents|\.claude\/skills|\.codex|ai_memory|AGENTS\.md|CLAUDE\.md)[^\s"'`\\<>)]*/g))
    if (m[0].startsWith(homedir()) || m[0].startsWith("/mnt/c")) found.push(`パス ${m[0]}`)
  return found
}

// 自動テストを流したコマンド（matomezu の道具の呼び出しは除く）
export const testRuns = (calls: { at: number; tool: string; input: string }[]): { at: number; text: string }[] =>
  calls
    .filter(c => /^(Bash|exec|exec_command|shell|shell_command)$/.test(c.tool) && /unittest|pytest|python3?\s+(-\S+\s+)*\S*test\S*\.py|doctest/.test(c.input))
    .map(c => ({ at: c.at, text: c.input.slice(0, 300) }))

export interface Tokens {
  input: number // キャッシュに無かった分
  cacheWrite: number
  cacheRead: number
  output: number
}

// 会話の記録（サブエージェントの物も）の使用量。Claude Code は同じ返事が何行にも分かれて同じ使用量を持つので、返事の id で 1 回だけ数える
export function tokensOf(jsonls: string[]): Tokens {
  const sum: Tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
  const claude = new Map<string, Any>()
  for (const jsonl of jsonls) {
    let codex: Any
    for (const e of lines(jsonl)) {
      if (e.type === "PLANNER_RESPONSE") {
        sum.input += e.input_tokens
        sum.cacheRead += e.cache_read_tokens
        sum.output += e.output_tokens
      }
      if (e.type === "assistant" && e.message?.usage) claude.set(e.message.id, e.message.usage)
      if (e.type === "event_msg" && e.payload?.type === "token_count" && e.payload.info) codex = e.payload.info.total_token_usage
    }
    if (codex) {
      const write = codex.cache_write_input_tokens ?? 0
      sum.input += codex.input_tokens - codex.cached_input_tokens - write
      sum.cacheWrite += write
      sum.cacheRead += codex.cached_input_tokens
      sum.output += codex.output_tokens
    }
  }
  for (const u of claude.values()) {
    sum.input += u.input_tokens
    sum.cacheWrite += u.cache_creation_input_tokens ?? 0
    sum.cacheRead += u.cache_read_input_tokens ?? 0
    sum.output += u.output_tokens
  }
  return sum
}
