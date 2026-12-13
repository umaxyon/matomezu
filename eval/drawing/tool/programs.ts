// 描き方の指針を比べる道具の、AI のプログラムごとの起動の仕方と、出力の読み方。
// どのプログラムも、試しの常駐だけを向く MCP（ラッパーのシェルで保管庫フォルダを決める）で、リポジトリの外の空のフォルダから、利用者の設定・記憶・フックを読まずに起動する。
// プログラムを足すときは PROGRAMS に 1 つ足す（起動のコマンドと、出力から数を読む関数）

import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// 試しの常駐（resident.ts が立てる。ここに置くのは、テストの読むこのファイルから常駐を作る scripts へ届かないように）
export interface Resident {
  url: string
  token: string
  home: string
  guidesFile: string
  binary: string
  cookie: string
  stop(): Promise<void>
}

export interface Launch {
  cmd: string[]
  env?: Record<string, string>
}

// 1 回の出力から読む数
export interface Usage {
  toolCalls: Record<string, number> // MCP のツールの名前 → 呼んだ回数
  actionsIds: string[] // actions に渡した ids（ページのタイプの全文を読んだかを見る）
  turns?: number
  inputTokens?: number
  outputTokens?: number
  costUSD?: number
  final?: string // 最後の答えの文（頭だけ）
}

export interface Program {
  name: string
  client: string // matomezu の MCP のコマンド（matomezu <client> mcp）
  // MCP の呼び出しにセッション id を添える（mcp-proxy.ts。セッション id をフックで結ぶプログラム）。join でセッション id を運ぶと、受け入れた時点で準備中でない
  addsSession: boolean
  launch(o: { prompt: string; model: string; effort?: string; mcp: string; cell: string; session: string }): Launch
  read(stdout: string): Usage
}

// MCP のラッパー: 保管庫フォルダを試しの常駐の物にし、開発の常駐へ切り替わる手がかり（作業フォルダ・Codex の入れた場所）を外す
export function mcpWrapper(r: Resident, cache: string, program: Program, cell: string, session: string): string {
  const client = program.client
  const empty = join(cache, "empty-home")
  mkdirSync(empty, { recursive: true })
  const path = join(cache, `mcp-${client}.sh`)
  writeFileSync(
    path,
    [
      "#!/bin/sh",
      `cd '${cell}' || exit 1`,
      "unset CLAUDE_PROJECT_DIR",
      `export MATOMEZU_HOME='${r.home}'`,
      `export CODEX_HOME='${empty}'`,
      program.addsSession
        ? `exec '${process.execPath}' '${join(import.meta.dir, "mcp-proxy.ts")}' '${session}' '${r.binary}' ${client} mcp`
        : `exec '${r.binary}' ${client} mcp`,
      "",
    ].join("\n"),
  )
  chmodSync(path, 0o755)
  return path
}

const head = (s: unknown) => (typeof s === "string" ? s.slice(0, 300) : undefined)

const claude: Program = {
  name: "claude",
  client: "claude-code",
  addsSession: true,
  launch({ prompt, model, effort, mcp, cell, session }) {
    const config = join(cell, "..", "claude-mcp.json")
    writeFileSync(config, JSON.stringify({ mcpServers: { matomezu: { command: mcp, args: [] } } }))
    return {
      cmd: [
        "claude",
        "-p",
        prompt,
        "--model",
        model,
        ...(effort ? ["--effort", effort] : []),
        "--session-id",
        session,
        "--tools",
        "",
        "--setting-sources",
        "project",
        "--settings",
        JSON.stringify({ autoMemoryEnabled: false }),
        "--strict-mcp-config",
        "--mcp-config",
        config,
        "--allowedTools",
        "mcp__matomezu",
        "--output-format",
        "stream-json",
        "--verbose",
      ],
    }
  },
  read(stdout) {
    const usage: Usage = { toolCalls: {}, actionsIds: [] }
    for (const line of stdout.split("\n")) {
      if (!line.trim().startsWith("{")) continue
      // biome-ignore lint/suspicious/noExplicitAny: Claude Code の stream-json の行
      let ev: any
      try {
        ev = JSON.parse(line)
      } catch {
        continue
      }
      if (ev.type === "assistant") {
        for (const c of ev.message?.content ?? []) {
          if (c.type === "tool_use") {
            const name = String(c.name).replace(/^mcp__matomezu__/, "")
            usage.toolCalls[name] = (usage.toolCalls[name] ?? 0) + 1
            if (name === "actions") usage.actionsIds.push(...(c.input?.ids ?? []))
          }
        }
      }
      if (ev.type === "result") {
        usage.turns = ev.num_turns
        usage.costUSD = ev.total_cost_usd
        usage.inputTokens =
          (ev.usage?.input_tokens ?? 0) +
          (ev.usage?.cache_read_input_tokens ?? 0) +
          (ev.usage?.cache_creation_input_tokens ?? 0)
        usage.outputTokens = ev.usage?.output_tokens
        usage.final = head(ev.result)
      }
    }
    return usage
  },
}

const codex: Program = {
  name: "codex",
  client: "codex",
  addsSession: false,
  launch({ prompt, model, effort, mcp, cell }) {
    return {
      cmd: [
        "codex",
        "exec",
        "--ignore-user-config",
        "--skip-git-repo-check",
        "--ephemeral",
        "-s",
        "read-only",
        "-C",
        cell,
        "-m",
        model,
        ...(effort ? ["-c", `model_reasoning_effort=${effort}`] : []),
        "-c",
        `mcp_servers.matomezu.command="${mcp}"`,
        "-c",
        'mcp_servers.matomezu.default_tools_approval_mode="approve"',
        "-c",
        "mcp_servers.matomezu.tool_timeout_sec=120",
        "--json",
        prompt,
      ],
    }
  },
  read(stdout) {
    const usage: Usage = { toolCalls: {}, actionsIds: [], turns: 0, inputTokens: 0, outputTokens: 0 }
    for (const line of stdout.split("\n")) {
      if (!line.trim().startsWith("{")) continue
      // biome-ignore lint/suspicious/noExplicitAny: Codex の --json の行
      let ev: any
      try {
        ev = JSON.parse(line)
      } catch {
        continue
      }
      if (ev.type === "item.completed" && ev.item?.type === "mcp_tool_call") {
        const name = String(ev.item.tool)
        usage.toolCalls[name] = (usage.toolCalls[name] ?? 0) + 1
        if (name === "actions") usage.actionsIds.push(...idsOf(ev.item.arguments))
      }
      if (ev.type === "item.completed" && ev.item?.type === "agent_message") usage.final = head(ev.item.text)
      if (ev.type === "turn.completed") {
        usage.turns = (usage.turns ?? 0) + 1
        usage.inputTokens = (usage.inputTokens ?? 0) + (ev.usage?.input_tokens ?? 0)
        usage.outputTokens =
          (usage.outputTokens ?? 0) + (ev.usage?.output_tokens ?? 0) + (ev.usage?.reasoning_output_tokens ?? 0)
      }
    }
    return usage
  },
}

// actions に渡した ids（Codex の出力の arguments は、物でも JSON の文字列でも読む）
function idsOf(args: unknown): string[] {
  const v = typeof args === "string" ? (JSON.parse(args || "{}") as unknown) : args
  const ids = (v as { ids?: unknown } | undefined)?.ids
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []
}

export const PROGRAMS: Record<string, Program> = { claude, codex }

// MCP のラッパーが試しの常駐に届くかを、list_books で確かめる（印のブックが見えるか）。届かなければ回さない
export async function probe(mcp: string, marker: string): Promise<boolean> {
  const input = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "eval", version: "1" } },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_books", arguments: {} } },
  ]
    .map(m => JSON.stringify(m))
    .join("\n")
  const p = Bun.spawn([mcp], { stdin: new Blob([`${input}\n`]), stdout: "pipe", stderr: "ignore" })
  const timer = setTimeout(() => p.kill(), 15_000)
  let out = ""
  const reader = p.stdout.getReader()
  const dec = new TextDecoder()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    out += dec.decode(value)
    if (out.includes('"id":2')) break
  }
  clearTimeout(timer)
  p.kill()
  return out.includes(marker)
}
