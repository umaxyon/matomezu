// 描き方の指針を比べる道具: 回す表（eval/drawing/plans/*.json）の組ごとに、試しの常駐（別の保管庫フォルダの開発版）を立て、
// AI のプログラムを画面なしで起動してお題を図面に描かせ、描いた図を数えて 1 回 1 行の記録（results/runs.jsonl）に足し、比べる表（results/report.md）を書く。
//
//   bun scripts/eval-drawing.ts run <plan>      回す（記録に済んだ組は飛ばす。--fresh で記録を見ずに回す。--rebuild で実行ファイルを作り直す）
//   bun scripts/eval-drawing.ts rescore         記録の回を、試しの常駐に残った図から数え直す（数え方を直したとき）
//   bun scripts/eval-drawing.ts report          記録から比べる表を書く
//
// 手順とプログラム・モデル・ストラテジの足し方は eval/drawing/README.md

import { createHash, randomUUID } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { mcpWrapper, PROGRAMS, probe, type Usage } from "./eval-drawing/programs"
import {
  aiGet,
  ensureBinary,
  type Resident,
  startResident,
  userData,
  userPerform,
  writeGuides,
} from "./eval-drawing/resident"
import { type ReadPage, type Score, score } from "./eval-drawing/score"
import { applyInjections, type Cell, DRAWING, type Strategy, type Subject } from "./eval-drawing/strategy"

const ROOT = resolve(import.meta.dir, "..", "eval", "drawing")
const CACHE = join(ROOT, ".cache")
const RUNS = join(ROOT, "results", "runs.jsonl")
const REPORT = join(ROOT, "results", "report.md")
const CELL_TIMEOUT_MS = Number(process.env.EVAL_CELL_TIMEOUT_SEC ?? 900) * 1000

interface Plan {
  title: string
  programs: { program: string; model: string; effort?: string }[]
  strategies: string[]
  subjects: string[]
  modes: string[]
  repeats: number
}

export interface Row {
  at: string
  plan: string
  key: string
  program: string
  model: string
  effort?: string
  mode: string
  strategy: string
  subject: string
  set: string
  repeat: number
  injections: string // 差し込みの中身のハッシュ（指針の文が変われば変わる）
  cli: string
  status: "done" | "timeout" | "failed" | "not-joined"
  seconds: number
  readGuide: boolean // actions で図面のタイプの全文を読んだか
  usage?: Usage
  score?: Score
  book?: string
  page?: string
  error?: string
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const keyOf = (c: Omit<Cell, "subject"> & { subject: string }) =>
  [c.program, c.model, c.effort ?? "", c.mode, c.strategy, c.subject, c.repeat].join("|")

function loadSubject(id: string): Subject {
  return JSON.parse(readFileSync(join(ROOT, "subjects", `${id}.json`), "utf8")) as Subject
}

async function loadStrategy(id: string): Promise<Strategy> {
  return (await import(join(ROOT, "strategies", `${id}.ts`))).default as Strategy
}

function cliVersion(program: string): string {
  const p = Bun.spawnSync([program === "claude" ? "claude" : "codex", "--version"], {
    stdout: "pipe",
    stderr: "ignore",
  })
  return p.stdout.toString().trim()
}

function readRows(): Row[] {
  if (!existsSync(RUNS)) return []
  return readFileSync(RUNS, "utf8")
    .split("\n")
    .filter(l => l.trim())
    .map(l => JSON.parse(l) as Row)
}

// 頼みの文
function promptOf(cell: Cell, room: string, page: string, before: string, after: string): string {
  return [
    before,
    `Join matomezu with the join tool as the workroom "${room}". If it answers that you wait for the user, call view every few seconds until you have joined (the user accepts it soon).`,
    `Then draw what the request below asks on the drawing page ${page} (it is empty and already made: draw on it, do not make another page or book). Write the texts of the figure in Japanese.`,
    `Request: ${cell.subject.request}`,
    "When the figure is finished, answer with one line that it is done.",
    after,
  ]
    .filter(s => s.trim())
    .join("\n\n")
}

// 頼まれた参加を、そのワークルームの名前の新しいワークルームに受け入れる（試しの常駐だけで。利用者が 2026-12-12 に認めた）
async function acceptJoin(r: Resident, room: string, until: () => boolean): Promise<boolean> {
  while (!until()) {
    const data = await userData(r)
    const participants = (
      data.records as Record<string, Record<string, { id: string; state: string; wantedName?: string }>>
    )["@matomezu/base:participant"]
    const asked = Object.values(participants ?? {}).find(x => x.state === "requested" && x.wantedName === room)
    if (asked) {
      await userPerform(
        r,
        "@matomezu/base:participant-accept",
        { newWorkroom: { name: room, bird: "inko", palette: "orange" } },
        { record: asked.id },
      )
      return true
    }
    await sleep(500)
  }
  return false
}

async function runCell(r: Resident, cell: Cell, plan: string, strategy: Strategy, marker: string): Promise<Row> {
  const program = PROGRAMS[cell.program]
  if (!program) throw new Error(`知らないプログラム ${cell.program}（programs.ts の PROGRAMS）`)
  const injections = strategy.inject(cell)
  const applied = applyInjections(injections)
  writeGuides(r, applied.guides)
  const key = keyOf({ ...cell, subject: cell.subject.id })
  const room = `eval-${createHash("sha256").update(`${key}|${Date.now()}`).digest("hex").slice(0, 10)}`
  const made = await userPerform<{ book: string; page: { page: string } }>(r, "@matomezu/base:book-create", {
    title: room,
    page: { type: DRAWING, title: cell.subject.title, paper: "@matomezu/base:a4", orientation: "landscape" },
  })
  const base: Row = {
    at: new Date().toISOString(),
    plan,
    key,
    program: cell.program,
    model: cell.model,
    ...(cell.effort ? { effort: cell.effort } : {}),
    mode: cell.mode,
    strategy: cell.strategy,
    subject: cell.subject.id,
    set: cell.subject.set,
    repeat: cell.repeat,
    injections: createHash("sha256").update(JSON.stringify(injections)).digest("hex").slice(0, 12),
    cli: cliVersion(cell.program),
    status: "failed",
    seconds: 0,
    readGuide: false,
    book: made.book,
    page: made.page.page,
  }
  const work = mkdtempSync(join(tmpdir(), "matomezu-eval-"))
  const cellDir = join(work, "cell")
  mkdirSync(cellDir)
  const session = randomUUID()
  const mcp = mcpWrapper(r, work, program, cellDir, session)
  if (!(await probe(mcp, marker))) return { ...base, error: "MCP が試しの常駐に届かない（回さなかった）" }
  const launch = program.launch({
    prompt: promptOf(cell, room, made.page.page, applied.before, applied.after),
    model: cell.model,
    effort: cell.effort,
    mcp,
    cell: cellDir,
    session,
  })
  const started = Date.now()
  const child = Bun.spawn(launch.cmd, {
    cwd: cellDir,
    env: { ...process.env, ...launch.env, CLAUDE_PROJECT_DIR: cellDir },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  let exited = false
  const accepted = acceptJoin(r, room, () => exited).catch((e: Error) => {
    console.log(`  受け入れに失敗: ${e.message}`)
    child.kill()
    return false
  })
  const timer = setTimeout(() => child.kill(), CELL_TIMEOUT_MS)
  const stdout = await new Response(child.stdout).text()
  const code = await child.exited
  exited = true
  clearTimeout(timer)
  writeFileSync(join(work, "stdout.txt"), stdout)
  const usage = program.read(stdout)
  const row: Row = {
    ...base,
    seconds: Math.round((Date.now() - started) / 1000),
    usage,
    readGuide: usage.actionsIds.includes(DRAWING),
    status: Date.now() - started >= CELL_TIMEOUT_MS ? "timeout" : code === 0 ? "done" : "failed",
  }
  if (!(await accepted)) return { ...row, status: "not-joined", error: `参加の頼みが来なかった（${work}/stdout.txt）` }
  try {
    const read = await aiGet<ReadPage>(r, `/api/ai/pages/${made.page.page}`)
    return { ...row, score: score(read, cell.subject) }
  } catch (e) {
    return { ...row, error: `数えられなかった: ${(e as Error).message}` }
  }
}

async function run(planName: string, fresh: boolean, rebuild: boolean) {
  const plan = JSON.parse(readFileSync(join(ROOT, "plans", `${planName}.json`), "utf8")) as Plan
  const done = new Set(
    fresh
      ? []
      : readRows()
          .filter(x => x.status === "done")
          .map(x => x.key),
  )
  const cells: Cell[] = []
  for (const p of plan.programs)
    for (const mode of plan.modes)
      for (const strategy of plan.strategies)
        for (const subject of plan.subjects)
          for (let repeat = 1; repeat <= plan.repeats; repeat++)
            cells.push({ ...p, mode, strategy, subject: loadSubject(subject), repeat })
  const todo = cells.filter(c => !done.has(keyOf({ ...c, subject: c.subject.id })))
  console.log(`${plan.title}: ${cells.length} 組のうち ${todo.length} 組を回す`)
  if (todo.length === 0) return
  const binary = await ensureBinary(CACHE, rebuild)
  const r = await startResident(ROOT, binary)
  const stop = async () => {
    await r.stop()
    process.exit(130)
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
  try {
    const marker = `eval-marker-${Date.now()}`
    await userPerform(r, "@matomezu/base:book-create", { title: marker })
    mkdirSync(join(ROOT, "results"), { recursive: true })
    for (const [i, cell] of todo.entries()) {
      const strategy = await loadStrategy(cell.strategy)
      const label = `${cell.program}/${cell.model}${cell.effort ? `/${cell.effort}` : ""} ${cell.strategy} ${cell.subject.id} #${cell.repeat}`
      console.log(`[${i + 1}/${todo.length}] ${label}`)
      const row = await runCell(r, cell, planName, strategy, marker)
      appendFileSync(RUNS, `${JSON.stringify(row)}\n`)
      const s = row.score
      console.log(
        `  ${row.status} ${row.seconds}s${s ? ` 重なり ${s.overlaps} 切れ ${s.truncated} 交わり ${s.crossings} 横切り ${s.crossesBox} 言葉 ${s.words.toFixed(2)} 線 ${s.linesOk.toFixed(2)} 内包 ${s.nestOk.toFixed(2)}` : ""}${row.error ? ` ${row.error}` : ""}`,
      )
      if (row.error?.startsWith("MCP が試しの常駐に届かない")) throw new Error(row.error)
    }
  } finally {
    await r.stop()
  }
  report()
}

// 記録の回を、試しの常駐に残った図から数え直す
async function rescore() {
  const rows = readRows()
  const r = await startResident(ROOT, await ensureBinary(CACHE, false))
  try {
    const next: Row[] = []
    for (const row of rows) {
      if (!row.page || !row.score) {
        next.push(row)
        continue
      }
      const read = await aiGet<ReadPage>(r, `/api/ai/pages/${row.page}`)
      next.push({ ...row, score: score(read, loadSubject(row.subject)) })
    }
    writeFileSync(RUNS, next.map(x => `${JSON.stringify(x)}\n`).join(""))
    console.log(`${next.filter(x => x.score).length} 回を数え直した`)
  } finally {
    await r.stop()
  }
  report()
}

// 記録から比べる表を書く: プログラム・モデル・effort・ストラテジ・お題の組（tune / check）ごとに、平均と最悪
export function report() {
  const rows = readRows().filter(x => x.score)
  const groups = new Map<string, Row[]>()
  for (const x of rows) {
    const k = [x.program, x.model, x.effort ?? "", x.strategy, x.set].join("|")
    groups.set(k, [...(groups.get(k) ?? []), x])
  }
  const lowerBetter = ["overlaps", "truncated", "crossings", "crossesBox", "edgeRuns", "endText"] as const
  const higherBetter = ["words", "linesOk", "nestOk", "paperUse"] as const
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))
  const head = [
    "プログラム",
    "モデル",
    "effort",
    "ストラテジ",
    "お題",
    "回数",
    "指針を読んだ",
    ...lowerBetter,
    ...higherBetter,
    "呼んだ回数",
    "秒",
    "USD",
  ]
  const lines = [
    "# 描き方の指針の比べ",
    "",
    `書いた時刻: ${new Date().toISOString()}。数は「平均 / 最悪」。overlaps〜endText は少ないほど、words〜paperUse は多いほど良い。`,
    "お題 tune は指針を直すのに使った物、check は確かめるだけの物。",
    "",
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
  ]
  for (const [k, list] of [...groups.entries()].sort()) {
    const [program, model, effort, strategy, set] = k.split("|")
    const scores = list.map(x => x.score as Score)
    const avg = (f: (s: Score) => number) => scores.reduce((n, s) => n + f(s), 0) / scores.length
    const calls = list.map(x => Object.values(x.usage?.toolCalls ?? {}).reduce((a, b) => a + b, 0))
    lines.push(
      `| ${[
        program,
        model,
        effort,
        strategy,
        set,
        list.length,
        `${list.filter(x => x.readGuide).length}/${list.length}`,
        ...lowerBetter.map(f => `${fmt(avg(s => s[f]))} / ${Math.max(...scores.map(s => s[f]))}`),
        ...higherBetter.map(f => `${fmt(avg(s => s[f]))} / ${fmt(Math.min(...scores.map(s => s[f])))}`),
        fmt(calls.reduce((a, b) => a + b, 0) / calls.length),
        fmt(list.reduce((n, x) => n + x.seconds, 0) / list.length),
        list.some(x => x.usage?.costUSD !== undefined)
          ? fmt(list.reduce((n, x) => n + (x.usage?.costUSD ?? 0), 0) / list.length)
          : "-",
      ].join(" | ")} |`,
    )
  }
  const failed = readRows().filter(x => !x.score)
  if (failed.length > 0) {
    lines.push("", "## 数えられなかった回", "")
    for (const x of failed) lines.push(`- ${x.at} ${x.key}: ${x.status} ${x.error ?? ""}`)
  }
  mkdirSync(join(ROOT, "results"), { recursive: true })
  writeFileSync(REPORT, `${lines.join("\n")}\n`)
  console.log(`比べる表: ${REPORT}`)
}

if (import.meta.main) {
  const [cmd, plan] = process.argv.slice(2)
  const flags = new Set(process.argv.slice(2).filter(a => a.startsWith("--")))
  if (cmd === "run" && plan) await run(plan, flags.has("--fresh"), flags.has("--rebuild"))
  else if (cmd === "rescore") await rescore()
  else if (cmd === "report") report()
  else {
    console.log("使い方: bun scripts/eval-drawing.ts run <plan>（eval/drawing/plans の名前）| rescore | report")
    console.log(`回す表: ${readdirSync(join(ROOT, "plans")).join(", ")}`)
    process.exit(2)
  }
}
