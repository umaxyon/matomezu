// 型の確かめ（package.json の typecheck）。-p で渡された tsconfig ごとの bun check を、同時にいくつか流す。
// どれかが落ちれば、落ちた物の出力を並べて 1 で終わる
//   bun scripts/typecheck.ts -p <tsconfig かそのフォルダ>...
// 渡す tsconfig は package.json の typecheck に -p で書く（根の tsconfig が外すフォルダの tsconfig がそこに在るかを、テストが -p から読んで見張る）
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { availableParallelism, constants } from "node:os"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "..")

export function projectsFrom(argv: string[]): string[] {
  const projects: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== "-p") throw new Error(`-p <tsconfig> の並びでない: ${argv[i]}`)
    const p = argv[++i]
    if (!p) throw new Error("-p のあとに tsconfig が無い")
    projects.push(p)
  }
  return projects
}

// bun check 1 つが使うスレッドの数
const CHECK_THREADS = 2

type Checked = { project: string; code: number; out: string }

function check(project: string): Promise<Checked> {
  return new Promise(res => {
    // --no-pretty --all: 誤りを 1 行ずつ、まとめずに全部出す（AI の中で動くと既定の形が変わる。step-failures.ts の typecheckFailures がこの行を読む）
    const child = spawn(
      process.execPath,
      ["check", "--noEmit", "--no-pretty", "--all", `--threads=${CHECK_THREADS}`, "-p", project],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
    )
    let out = ""
    child.stdout.on("data", d => (out += d))
    child.stderr.on("data", d => (out += d))
    child.on("error", err => res({ project, code: 1, out: String(err) }))
    // シグナルで止められた bun check（メモリの枠で止められたなど）は出力が無いので、止められたことを書き、128 + シグナルの番号を返す
    // （テスターと merge-request.ts が、落ちでなく止められたと見分ける）
    child.on("close", (code, signal) =>
      res(
        signal
          ? {
              project,
              code: 128 + (constants.signals[signal] ?? 0),
              out: `${out}bun check がシグナル ${signal} で止められた\n`,
            }
          : { project, code: code ?? 1, out },
      ),
    )
  })
}

// bun check 1 つが使うメモリの見積もり（いちばん重いプロジェクトの峰に、余りを足す）
export const CHECK_MB = 800

// 上限のある cgroup 1 つの、上限・使っている量・すぐ返せるページキャッシュ（MB）
export type Budget = { maxMB: number; currentMB: number; inactiveFileMB: number }

// 上限のある cgroup のうち、いちばん空きの少ない所に、bun check をあといくつ起こせるか。上限が無ければ Infinity
export function roomFor(budgets: Budget[], per = CHECK_MB): number {
  const free = Math.min(...budgets.map(b => b.maxMB - b.currentMB + b.inactiveFileMB))
  return free === Infinity ? Infinity : Math.max(0, Math.floor(free / per))
}

// 起こした bun check がメモリを使い切るまでの見積もり
const YOUNG_MS = 15_000

const MB = 1048576
const readNum = (file: string): number | undefined => {
  try {
    const t = readFileSync(file, "utf8").trim()
    return t === "max" ? undefined : Number(t)
  } catch {
    return undefined
  }
}

// 自分の cgroup から根までの、上限のある物（cgroup の無い所では空）
function budgets(): Budget[] {
  let path: string
  try {
    path = readFileSync("/proc/self/cgroup", "utf8").trim().split(":").pop() ?? ""
  } catch {
    return []
  }
  const out: Budget[] = []
  for (let p = path; p !== "" && p !== "/"; p = p.slice(0, p.lastIndexOf("/"))) {
    const dir = `/sys/fs/cgroup${p}`
    const max = readNum(`${dir}/memory.max`)
    const current = readNum(`${dir}/memory.current`)
    if (max === undefined || current === undefined) continue
    let inactive = 0
    try {
      inactive = Number(/^inactive_file (\d+)$/m.exec(readFileSync(`${dir}/memory.stat`, "utf8"))?.[1] ?? 0)
    } catch {}
    out.push({ maxMB: max / MB, currentMB: current / MB, inactiveFileMB: inactive / MB })
  }
  return out
}

// 同時に流す数は、全部のスレッドを合わせてコアの半分まで。
// そのうえ、次の bun check を起こす前に毎回、上の枠（scripts/mem-cap.ts）の空きを見て、足りなければ待つ（いつも 1 つは流す）。
// ほかの物（テスターの go・e2e）があとから膨らむので、始める時に 1 回見るだけでは溢れる
export async function checkAll(
  projects: string[],
  width = Math.max(1, Math.floor(availableParallelism() / 2 / CHECK_THREADS)),
  room = () => roomFor(budgets()),
) {
  const results: Checked[] = []
  const queue = [...projects]
  let running = 0
  // 起こしてまもない bun check は、まだメモリを使い切っていないので、空きから見積もりの分を引く
  const starts: number[] = []
  const young = () => starts.filter(t => Date.now() - t < YOUNG_MS).length
  const worker = async () => {
    for (;;) {
      while (running > 0 && queue.length > 0 && room() - young() < 1) await Bun.sleep(1000)
      const project = queue.shift()
      if (project === undefined) return
      starts.push(Date.now())
      running++
      try {
        results.push(await check(project))
      } finally {
        running--
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, projects.length) }, worker))
  return projects.flatMap(p => results.filter(r => r.project === p))
}

if (import.meta.main) {
  const projects = projectsFrom(process.argv.slice(2))
  const failed = (await checkAll(projects)).filter(r => r.code !== 0)
  for (const f of failed) process.stdout.write(`bun check -p ${f.project}\n${f.out}\n`)
  // 止められた bun check があれば、そのコード（128 を超える）で終わる
  process.exitCode = failed.length === 0 ? 0 : Math.max(1, ...failed.map(f => (f.code > 128 ? f.code : 1)))
}
