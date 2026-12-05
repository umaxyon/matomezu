// 取り込みのキューがテストを流す間の、機械の重さの記録と、e2e の落ちに添える一言。
// 記録（startLoadRecord）は 5 秒ごとに load.log へ 1 行の json を足す: 1 分の loadavg・CPU の待ち（/proc/pressure/cpu の some avg10）・
// steal（WSL などで外に取られた CPU の割合）・CPU を使った上位のプロセスと、それを worktree ごとに足した物。
// メモリは、機械の空き（/proc/meminfo の MemAvailable）と、プロセスの RSS（/proc/<pid>/statm）を worktree ごとに足した物（多い順の上位）。
// プロセスの CPU は /proc/<pid>/stat の utime+stime の前の回との差で測る（ps の %cpu は生きている間の平均で、その時の重さでない）。
// 落ちに添える一言（loadNote）は、落ちたテストの間の遅れ（通った回の所要時間の中央値と比べた倍率）と、重かった worktree
import { appendFileSync, existsSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs"
import { basename, join } from "node:path"

export const SAMPLE_MS = 5000
const CLK_TCK = 100
const TOP = 8

export type ProcTicks = { pid: number; comm: string; ticks: number; cwd: string; rssMB?: number }
export type Sample = {
  at: string
  load: number
  psi?: number
  steal?: number
  worktrees: { name: string; cpu: number }[]
  top: { pid: number; comm: string; where: string; cpu: number }[]
  // 機械のメモリの空き（MB）と、worktree ごとの RSS の和（MB、多い順の上位）
  memAvailMB?: number
  mem?: { name: string; mb: number }[]
}

// cwd がどの worktree の中か（いちばん長く合う worktree の名前。どれにも無ければ other）
export function placeOf(cwd: string, worktrees: string[]): string {
  let best = ""
  for (const w of worktrees) if ((cwd === w || cwd.startsWith(`${w}/`)) && w.length > best.length) best = w
  return best === "" ? "other" : basename(best)
}

// 前の回と今の回の刻みから、プロセスごとの CPU（100 で 1 つのスレッドを使い切り）と、worktree ごとに足した物（多い順）
export function cpuShares(
  before: Map<number, number>,
  now: ProcTicks[],
  ms: number,
  worktrees: string[],
): Pick<Sample, "worktrees" | "top"> {
  const used = now
    .filter(p => before.has(p.pid))
    .map(p => ({
      pid: p.pid,
      comm: p.comm,
      where: placeOf(p.cwd, worktrees),
      cpu: Math.round((((p.ticks - (before.get(p.pid) ?? 0)) / CLK_TCK) * 100_000) / ms),
    }))
    .filter(p => p.cpu > 0)
    .sort((a, b) => b.cpu - a.cpu)
  const by = new Map<string, number>()
  for (const p of used) by.set(p.where, (by.get(p.where) ?? 0) + p.cpu)
  return {
    worktrees: [...by].map(([name, cpu]) => ({ name, cpu })).sort((a, b) => b.cpu - a.cpu),
    top: used.slice(0, TOP),
  }
}

// プロセスの RSS を worktree ごとに足した物（MB、多い順の上位 TOP 個）
export function memShares(ps: ProcTicks[], worktrees: string[]): { name: string; mb: number }[] {
  const by = new Map<string, number>()
  for (const p of ps) if (p.rssMB) by.set(placeOf(p.cwd, worktrees), (by.get(placeOf(p.cwd, worktrees)) ?? 0) + p.rssMB)
  return [...by]
    .map(([name, mb]) => ({ name, mb: Math.round(mb) }))
    .sort((a, b) => b.mb - a.mb)
    .slice(0, TOP)
}

// /proc/meminfo の MemAvailable（MB）
export function parseMemAvailable(meminfo: string): number | undefined {
  const m = /^MemAvailable:\s+(\d+) kB/m.exec(meminfo)
  return m ? Math.round(Number(m[1]) / 1024) : undefined
}

// /proc/<pid>/statm の RSS（2 つ目、ページの数。ページは 4KB）を MB で
const rssOf = (statm: string | undefined) => {
  const pages = Number(statm?.split(" ")[1])
  return Number.isNaN(pages) ? undefined : (pages * 4096) / 1048576
}

// /proc/<pid>/stat の utime+stime と comm（読めなければ undefined）
export function parseStat(stat: string): { comm: string; ticks: number } | undefined {
  const open = stat.indexOf("(")
  const close = stat.lastIndexOf(")")
  if (open < 0 || close < open) return undefined
  const rest = stat
    .slice(close + 2)
    .split(" ")
    .map(Number)
  const ticks = (rest[11] ?? Number.NaN) + (rest[12] ?? Number.NaN)
  return Number.isNaN(ticks) ? undefined : { comm: stat.slice(open + 1, close), ticks }
}

// /proc/stat の cpu の行から、全体と steal の刻み
export function parseCpuLine(stat: string): { total: number; steal: number } | undefined {
  const line = stat.split("\n").find(l => l.startsWith("cpu "))
  if (!line) return undefined
  const n = line.trim().split(/\s+/).slice(1).map(Number)
  return { total: n.reduce((a, b) => a + b, 0), steal: n[7] ?? 0 }
}

const read = (p: string) => {
  try {
    return readFileSync(p, "utf8")
  } catch {
    return undefined
  }
}

function procs(): ProcTicks[] {
  const out: ProcTicks[] = []
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue
    const s = parseStat(read(`/proc/${name}/stat`) ?? "")
    if (!s) continue
    let cwd = ""
    try {
      cwd = readlinkSync(`/proc/${name}/cwd`)
    } catch {}
    out.push({ pid: Number(name), cwd, rssMB: rssOf(read(`/proc/${name}/statm`)), ...s })
  }
  return out
}

// 記録を始め、止める関数を返す。/proc が無い所（Linux でない）では何もしない
export function startLoadRecord(file: string, worktrees: string[]): () => void {
  if (!existsSync("/proc/loadavg")) return () => {}
  let last = Date.now()
  let ticks = new Map(procs().map(p => [p.pid, p.ticks]))
  let cpu = parseCpuLine(read("/proc/stat") ?? "")
  const timer = setInterval(() => {
    try {
      const now = Date.now()
      const ps = procs()
      const nextCpu = parseCpuLine(read("/proc/stat") ?? "")
      const psi = /some avg10=([\d.]+)/.exec(read("/proc/pressure/cpu") ?? "")
      const memAvailMB = parseMemAvailable(read("/proc/meminfo") ?? "")
      const sample: Sample = {
        at: new Date(now).toISOString(),
        load: Number((read("/proc/loadavg") ?? "0").split(" ")[0]),
        ...(psi ? { psi: Number(psi[1]) } : {}),
        ...(cpu && nextCpu && nextCpu.total > cpu.total
          ? { steal: Math.round(((nextCpu.steal - cpu.steal) * 100) / (nextCpu.total - cpu.total)) }
          : {}),
        ...cpuShares(ticks, ps, now - last, worktrees),
        ...(memAvailMB === undefined ? {} : { memAvailMB }),
        mem: memShares(ps, worktrees),
      }
      appendFileSync(file, `${JSON.stringify(sample)}\n`)
      last = now
      ticks = new Map(ps.map(p => [p.pid, p.ticks]))
      cpu = nextCpu
    } catch {}
  }, SAMPLE_MS)
  return () => clearInterval(timer)
}

export function readSamples(file: string): Sample[] {
  return (read(file) ?? "")
    .split("\n")
    .filter(Boolean)
    .flatMap(l => {
      try {
        return [JSON.parse(l) as Sample]
      } catch {
        return []
      }
    })
}

// ---- e2e の落ちに添える一言 ----

type PwResult = { status: string; startTime?: string; duration: number }
type PwTest = { projectName?: string; results: PwResult[] }
type PwSpec = { title: string; file: string; line: number; tests: PwTest[] }
type PwSuite = { specs?: PwSpec[]; suites?: PwSuite[] }
export type Ran = { key: string; where: string; start: number; ms: number; passed: boolean }

// playwright の json の報告から、テストごとのはじめの回（key はプロジェクトと題、where はファイルと行）
export function ranOf(json: string): Ran[] {
  let report: { suites?: PwSuite[] }
  try {
    report = JSON.parse(json)
  } catch {
    return []
  }
  const out: Ran[] = []
  const walk = (s: PwSuite) => {
    for (const spec of s.specs ?? [])
      for (const t of spec.tests) {
        const r = t.results[0]
        if (!r?.startTime) continue
        out.push({
          key: `${t.projectName ?? ""}|${spec.file}|${spec.title}`,
          where: `${spec.file}:${spec.line}`,
          start: Date.parse(r.startTime),
          ms: r.duration,
          passed: r.status === "passed",
        })
      }
    for (const c of s.suites ?? []) walk(c)
  }
  for (const s of report.suites ?? []) walk(s)
  return out
}

// 通った回の所要時間の中央値（3 回より少ない物は入れない）
export function medians(runs: Ran[][]): Map<string, number> {
  const all = new Map<string, number[]>()
  for (const run of runs) for (const r of run) if (r.passed) all.set(r.key, [...(all.get(r.key) ?? []), r.ms])
  const out = new Map<string, number>()
  for (const [k, v] of all) {
    if (v.length < 3) continue
    const s = [...v].sort((a, b) => a - b)
    out.set(k, s[Math.floor(s.length / 2)] ?? 0)
  }
  return out
}

// from から to の間に始まった、通ったテストの遅れ（所要時間の和の、中央値の和に対する倍率）。比べる物が少なければ undefined
export function slowdown(run: Ran[], base: Map<string, number>, from: number, to: number): number | undefined {
  let took = 0
  let usual = 0
  for (const r of run) {
    const m = base.get(r.key)
    if (!r.passed || m === undefined || m < 200 || r.start < from || r.start > to) continue
    took += r.ms
    usual += m
  }
  return usual < 2000 ? undefined : took / usual
}

// from から to の間の記録で、worktree ごとの CPU の平均の多い順（上位 3 つ）
export function busiest(samples: Sample[], from: number, to: number): { name: string; cpu: number }[] {
  const within = samples.filter(s => Date.parse(s.at) >= from && Date.parse(s.at) <= to)
  const by = new Map<string, number>()
  for (const s of within) for (const w of s.worktrees) by.set(w.name, (by.get(w.name) ?? 0) + w.cpu)
  return [...by]
    .map(([name, cpu]) => ({ name, cpu: Math.round(cpu / within.length) }))
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 3)
}

const AROUND_MS = 20_000

// 落ちたテスト where に添える一言。落ちたテストの前後 20 秒の遅れと、重かった worktree（CPU は 100 で 1 スレッド）と、機械のメモリの空きの最小
export function loadNote(where: string, run: Ran[], base: Map<string, number>, samples: Sample[]): string {
  const r = run.find(x => x.where === where)
  if (!r) return ""
  const from = r.start - AROUND_MS
  const to = r.start + r.ms + AROUND_MS
  const slow = slowdown(run, base, from, to)
  const busy = busiest(samples, from, to)
  const avail = samples
    .filter(s => Date.parse(s.at) >= from && Date.parse(s.at) <= to && s.memAvailMB !== undefined)
    .map(s => s.memAvailMB ?? 0)
  const parts = [
    ...(slow === undefined ? [] : [`遅れ ${slow.toFixed(1)} 倍`]),
    ...(busy.length === 0 ? [] : [`重かった所 ${busy.map(b => `${b.name} ${b.cpu}%`).join("・")}`]),
    ...(avail.length === 0 ? [] : [`メモリの空き 最小 ${(Math.min(...avail) / 1024).toFixed(1)}GB`]),
  ]
  return parts.length === 0 ? "" : `（${parts.join("。")}）`
}

// 中央値に使う、前の回の e2e の報告（ログの置き場の下の、全部が通った物。新しい順に limit まで）
export function pastRuns(root: string, limit = 30): Ran[][] {
  if (!existsSync(root)) return []
  const files = readdirSync(root)
    .map(d => join(root, d, "e2e.json"))
    .filter(f => existsSync(f))
    .map(f => ({ f, at: statSync(f).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  const out: Ran[][] = []
  for (const { f } of files) {
    if (out.length >= limit) break
    const run = ranOf(read(f) ?? "")
    if (run.length > 100 && run.every(r => r.passed)) out.push(run)
  }
  return out
}
