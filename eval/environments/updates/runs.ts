// 道具だけの通し（run.ts --auto）の結果の入れ物と、GitHub で次に何を流すかの決め方
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { type Step, STEPS } from "../tool/steps"
import type { Report } from "./check"

export interface Run {
  version: string
  failed: Step[]
  unsupported?: Step[] // 未対応と分かっていて、そのとおりに落ちた段
  works?: Step[] // 未対応のはずが通った段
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

// 1 回の通しのフォルダの file を、GitHub に残すか。誰でも見られるので、合格の回は、表と、返事が出た所の画面だけ
export const keeps = (file: string, failed: boolean): boolean =>
  /^(result\.md|window\.png|screen-[\w-]+\.txt)$/.test(file) || (failed && /^(app-\d+\.log|resident\.log|window-.+\.png)$/.test(file))

// GitHub で流す環境。exe は、配布物を広げた中の実行ファイル（1 つのファイルで配る物は、取った物に付ける名前）
const EXES = [
  ["claude", "package/claude.exe", "package/claude"],
  ["codex", "package/vendor/x86_64-pc-windows-msvc/bin/codex.exe", "package/vendor/aarch64-apple-darwin/bin/codex"],
  ["opencode", "opencode.exe", "opencode"],
  ["grok", "grok.exe", "grok"],
  ["antigravity", "antigravity.exe", "antigravity"],
  ["muse", "muse.exe", "muse"],
] as const
// GitHub で流すデスクトップ版。アプリのほかに端末版も要る物は cli
const APPS = [
  ["opencode", "windows"],
  ["opencode", "mac"],
  ["claude", "windows", "cli"],
  ["claude", "mac", "cli"],
  ["codex", "windows"],
  ["codex", "mac"],
  ["antigravity", "windows"],
  ["antigravity", "mac"],
] as const
export interface OnGithub {
  id: string
  ai: string
  ui: "terminal" | "desktop"
  os: string
  exe: string // 端末版の実行ファイル（要らなければ空）
}
const LATEST = { windows: "windows-latest", mac: "macos-latest" }
const exeOf = (ai: string, os: "windows" | "mac") => EXES.find(e => e[0] === ai)?.[os === "windows" ? 1 : 2] ?? ""
export const ON_GITHUB: OnGithub[] = [
  ...EXES.flatMap(([ai]) => (["windows", "mac"] as const).map(os => ({ id: `${ai}-terminal-${os}`, ai, ui: "terminal" as const, os: LATEST[os], exe: exeOf(ai, os) }))).filter(t => t.exe !== ""),
  ...APPS.map(([ai, os, cli]) => ({ id: `${ai}-desktop-${os}`, ai, ui: "desktop" as const, os: LATEST[os], exe: cli ? exeOf(ai, os) : "" })),
]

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

export const isVersion = (v: unknown): v is string => typeof v === "string" && /^v?\d+\.\d+\.\d+(\.\d+)?(-[0-9A-Za-z.]+)?$/.test(v)

const areSteps = (v: unknown): v is Step[] => Array.isArray(v) && v.every(s => typeof s === "string" && Object.hasOwn(STEPS, s))

// GitHub から読んだ結果のうち、形の合う物だけ。字は AI への知らせと表に載るので、決まった形のほかは通さない
// 先の時刻の物は、いつまでも新しい方に残るので捨てる
export function cleanRuns(got: unknown, now = Date.now()): Runs {
  const out: Runs = {}
  for (const { id } of ON_GITHUB) {
    const run = (got as Record<string, Partial<Run>> | null)?.[id]
    if (!run || !isVersion(run.version) || !areSteps(run.failed) || ![run.unsupported, run.works].every(s => s === undefined || areSteps(s))) continue
    if (typeof run.at !== "string" || new Date(run.at).toJSON() !== run.at || Date.parse(run.at) > now + 3_600_000) continue
    if (!/^[0-9a-f]{7,40}$/.test(run.commit ?? "") || !/^[0-9a-f]+$/.test(run.mark ?? "")) continue
    out[id] = { version: run.version, failed: run.failed, ...(run.unsupported?.length ? { unsupported: run.unsupported } : {}), ...(run.works?.length ? { works: run.works } : {}), at: run.at, commit: run.commit as string, mark: run.mark }
  }
  return out
}

// 新しい版が出た・つながりに関わる所が変わった・結果が無い、のどれかの環境。all なら全部
export function plan(report: Report, before: Runs, mark: string, all: boolean): OnGithub[] {
  return ON_GITHUB.filter(t => {
    const version = report.found.find(f => f.id === t.id)?.version
    const had = before[t.id]
    return isVersion(version) && (all || had?.version !== version || had.mark !== mark)
  })
}
