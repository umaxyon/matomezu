// 道具だけの通し（run.ts --auto）の結果の入れ物と、GitHub で次に何を流すかの決め方
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { type Step, STEPS } from "../tool/steps"
import type { Report } from "./check"

export interface Run {
  version: string
  failed: Step[]
  at: string
  commit: string
  mark?: string // GitHub で流したときの、つながりに関わる所（LINKED）の印
}
// 環境（見回りの id）ごとの、最後の結果
export type Runs = Record<string, Run>

// 手元で --record を付けて流した結果。見張りの ai-updates.json と同じフォルダに置く
export const RUNS = "ai-runs.json"
export const localRuns = (dir: string): Runs => {
  const file = join(dir, RUNS)
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Runs) : {}
}

// 環境ごとに、新しい方の結果を採る
export function mergeRuns(a: Runs, b: Runs): Runs {
  const out = { ...a }
  for (const [id, run] of Object.entries(b)) if (!out[id] || out[id].at < run.at) out[id] = run
  return out
}

// GitHub で流す環境。package は npm の名前、tail は版の後ろに付く字、exe は広げた中の実行ファイル
export const ON_GITHUB = [
  { id: "claude-terminal-windows", os: "windows-latest", package: "@anthropic-ai/claude-code-win32-x64", tail: "", exe: "claude.exe" },
  { id: "claude-terminal-mac", os: "macos-latest", package: "@anthropic-ai/claude-code-darwin-arm64", tail: "", exe: "claude" },
  { id: "codex-terminal-windows", os: "windows-latest", package: "@openai/codex", tail: "-win32-x64", exe: "vendor/x86_64-pc-windows-msvc/bin/codex.exe" },
  { id: "codex-terminal-mac", os: "macos-latest", package: "@openai/codex", tail: "-darwin-arm64", exe: "vendor/aarch64-apple-darwin/bin/codex" },
] as const

// AI のプログラムと matomezu のつながりに関わる所。どれかが変わったら流し直す
export const LINKED = [
  "clients",
  "cmd/matomezu",
  "internal/aiwire",
  "internal/mcp",
  "internal/process",
  "internal/ptyrun",
  "internal/server",
  "eval/environments/run.ts",
  "eval/environments/programs",
  "eval/environments/tool",
]

export const isVersion = (v: unknown): v is string => typeof v === "string" && /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(v)

// GitHub から読んだ結果のうち、形の合う物だけ。字は AI への知らせと表に載るので、決まった形のほかは通さない
// 先の時刻の物は、いつまでも新しい方に残るので捨てる
export function cleanRuns(got: unknown, now = Date.now()): Runs {
  const out: Runs = {}
  for (const { id } of ON_GITHUB) {
    const run = (got as Record<string, Partial<Run>> | null)?.[id]
    if (!run || !isVersion(run.version) || !Array.isArray(run.failed) || !run.failed.every(s => Object.hasOwn(STEPS, s))) continue
    if (typeof run.at !== "string" || new Date(run.at).toJSON() !== run.at || Date.parse(run.at) > now + 3_600_000) continue
    if (!/^[0-9a-f]{7,40}$/.test(run.commit ?? "") || !/^[0-9a-f]+$/.test(run.mark ?? "")) continue
    out[id] = { version: run.version, failed: run.failed, at: run.at, commit: run.commit as string, mark: run.mark }
  }
  return out
}

export interface Planned {
  id: string
  name: string // run.ts に渡す名前
  os: string
  spec: string // npm pack に渡す名前と版
  version: string
  exe: string
}
// 新しい版が出た・つながりに関わる所が変わった・結果が無い、のどれかの環境。all なら全部
export function plan(report: Report, before: Runs, mark: string, all: boolean): Planned[] {
  return ON_GITHUB.flatMap(t => {
    const version = report.found.find(f => f.id === t.id)?.version
    if (!isVersion(version)) return []
    const had = before[t.id]
    if (!all && had?.version === version && had.mark === mark) return []
    return [{ id: t.id, name: t.id.replace(/-[a-z]+$/, ""), os: t.os, spec: `${t.package}@${version}${t.tail}`, version, exe: t.exe }]
  })
}
