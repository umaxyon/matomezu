// 重いテストと参加する AI のセッションを、メモリの上限の中で動かす。上限を超えると、その中のプロセスだけが止められ、WSL などの機械の全体は落ちない。
// systemd のユーザーのスコープ（systemd-run --user --scope）を、上限を付けた枠（slice）に入れる。枠は 2 つで、どちらも matomezu.slice の下にあり、
// matomezu.slice が全体の合計を縛る。テストの枠（テスターと、テスターの外で流す全部のテストと、integration の常駐 scripts/integration-dev.ts）と、セッションの枠（AI のセッションと、そこから流す物）。
// テストの枠には CPU の上限も置き、機械のコアの 1/3 を、ほかの物（WSL なら Windows の側も）に残す（TESTS_CPU_SHARE）。
// 枠の上限は、使う前に毎回 systemctl --user set-property --runtime で置く（/run に置かれ、機械を起動し直すと消える）。
// 段ごとの上限（capped の gb）は、枠の中で、その段だけが使い切らないように付ける。
// 使えない所（macOS・Windows・systemd の無い Linux）では上限を付けずに流す。Windows の bun test と queue-lock.ts の上限は scripts/win-job.ts。
// capped で流し終えたら、使ったメモリの最大と、止められた数と、自分の上限に達した回数を、標準エラーに 1 行（MEM_CAP_MARK で始まる）書く。
// 枠と段の上限は scripts のスクリプトが選び、手では選ばない（規約の「作業の進め方」の「テスト」）。
//   bun scripts/mem-cap.ts --prepare <枠>            枠の上限を置き、その枠で起こすときにコマンドの頭に付ける語を 1 行に 1 つ書く（scripts/relay-log/relay.sh がセッションを起こす前に使う）
//   bun scripts/mem-cap.ts --adopt                   このリポジトリの worktree で枠の外に動く AI のセッションを、子ごとセッションの枠へ移す（.claude/settings.json の SessionStart のフック）
// 上限に当たったときは、選ばれたプロセスだけを止める（OOMPolicy=continue）。既定の stop だと、同じ scope の全部が止まる（セッションから流したテストでセッションごと落ちる）
import { spawn, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { cpus } from "node:os"
import { argvOf, cwdOf, procFile, procPids, statOf } from "./proc"

export const MEM_CAP_MARK = "mem-cap:"

export const ALL = { slice: "matomezu.slice", gb: 34 }
export const SLICES = {
  tests: { slice: "matomezu-tests.slice", gb: 22 },
  sessions: { slice: "matomezu-sessions.slice", gb: 12 },
} as const
type SliceName = keyof typeof SLICES

// テストの枠が使ってよいコアの割合。テスターは go test と e2e を同時に流すので、上限が無いと重なる間に全部のコアを使い切る
const TESTS_CPU_SHARE = 2 / 3

let usable: boolean | undefined
export function capUsable(): boolean {
  usable ??=
    process.platform === "linux" &&
    spawnSync("systemd-run", ["--user", "--scope", "--quiet", "true"], { stdio: "ignore" }).status === 0
  return usable
}

// 枠 name に置く上限（systemctl set-property の値）。cores は機械のコアの数（bun test の中では availableParallelism が小さく出るので、cpus の数で数える）
export function sliceLimits(name: SliceName, cores: number): string[] {
  const mem = [`MemoryMax=${SLICES[name].gb}G`, "MemorySwapMax=0"]
  if (name !== "tests") return mem
  return [...mem, `CPUQuota=${Math.max(1, Math.floor(cores * TESTS_CPU_SHARE)) * 100}%`]
}

const setLimit = (slice: string, limits: string[]) =>
  spawnSync("systemctl", ["--user", "set-property", "--runtime", slice, ...limits], { stdio: "ignore" }).status === 0

// 枠と、その上の matomezu.slice に上限を置く。置けたか
function prepareSlice(name: SliceName): boolean {
  return (
    setLimit(ALL.slice, [`MemoryMax=${ALL.gb}G`, "MemorySwapMax=0"]) &&
    setLimit(SLICES[name].slice, sliceLimits(name, cpus().length))
  )
}

// スコープの中の bash が、コマンドを流したあとに自分の cgroup の memory.peak と memory.events の oom_kill・oom を書く。
// oom_kill は中のプロセスが止められた数で、上の枠が埋まって止められた物も数える。oom は自分の上限に達した回数
const epilogue = (gb: number) =>
  `"$@"; s=$?; cg=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup); echo "${MEM_CAP_MARK} peak=$(( $(cat $cg/memory.peak 2>/dev/null || echo 0) / 1048576 ))MB oom_kill=$(awk '/^oom_kill /{print $2}' $cg/memory.events 2>/dev/null || echo 0) oom=$(awk '/^oom /{print $2}' $cg/memory.events 2>/dev/null || echo 0) max=${gb}GB" >&2; exit $s`

// cmd を、テストの枠の中で gb の上限を付けて流す形にする（使えない所では cmd のまま）。
// OOMPolicy=continue: 止めるのは上限を超えた時に選ばれたプロセスだけにし、残りの bash が記録を書けるようにする
export function capped(cmd: string[], gb: number, can = capUsable() && prepareSlice("tests")): string[] {
  if (!can) return cmd
  return [
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    `--slice=${SLICES.tests.slice}`,
    "-p",
    `MemoryMax=${gb}G`,
    "-p",
    "MemorySwapMax=0",
    "-p",
    "OOMPolicy=continue",
    "bash",
    "-c",
    epilogue(gb),
    "mem-cap",
    ...cmd,
  ]
}

// 枠 name を使えるか（使える所で、上限を置けたか）
export const sliceReady = (name: SliceName): boolean => capUsable() && prepareSlice(name)

// 枠 name の中で起こすときに、コマンドの頭に付ける語
const scopeHead = (name: SliceName): string[] => [
  "systemd-run",
  "--user",
  "--scope",
  "--quiet",
  `--slice=${SLICES[name].slice}`,
  "-p",
  "OOMPolicy=continue",
]

// 開発の常駐に付ける、CPU の重み（ほかの scope は 100）。同じセッションの枠の中のテストや typecheck と取り合っても、利用者の操作を先に行えるように。
// テストの枠とは、枠どうしの重みが同じなので半分ずつになり、常駐 1 つには足りる
export const RESIDENT_WEIGHT = 1000

// 開発の常駐を起こす cmd を、セッションの枠の中で、重みを付けて動かす形にする（使えない所では cmd のまま）
export function residentInSlice(cmd: string[], can = sliceReady("sessions")): string[] {
  if (!can) return cmd
  return [...scopeHead("sessions"), "-p", `CPUWeight=${RESIDENT_WEIGHT}`, ...cmd]
}

// cmd を、枠 name の中で動かす形にする（段ごとの上限は付けない。使えない所では cmd のまま）
export function inSlice(cmd: string[], name: SliceName, can = capUsable() && prepareSlice(name)): string[] {
  if (!can) return cmd
  return [...scopeHead(name), ...cmd]
}

// 自分がすでに matomezu.slice の下にいるか（integration の常駐はテストの枠の中で起こされる。scripts/integration-dev.ts）
export function selfInMatomezu(): boolean {
  try {
    return inMatomezu(readFileSync("/proc/self/cgroup", "utf8").trim())
  } catch {
    return false
  }
}

// 自分がテストの枠の中にいるか（cgroup は /proc/self/cgroup の中身）
export function inTestsSlice(cgroup = selfCgroup()): boolean {
  return cgroup.split("/").includes(SLICES.tests.slice)
}

function selfCgroup(): string {
  try {
    return readFileSync("/proc/self/cgroup", "utf8").trim()
  } catch {
    return ""
  }
}

// ---- 動いているセッションを枠へ移す ----

export type Proc = { pid: number; ppid: number; argv: string[]; cwd: string; cgroup: string }
type Move = { unit: string; pids: number[] }

const AI = new Set(["claude", "codex"])
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
// AI のセッションの頭になるプロセス（claude・codex と、codex を包む matomezu run）
const isSession = (p: Proc) =>
  AI.has(baseName(p.argv[0] ?? "")) || (baseName(p.argv[0] ?? "") === "matomezu" && p.argv[1] === "run")
const inMatomezu = (cgroup: string) => cgroup.split("/").includes(ALL.slice)

// procs から、移す物を決める。ours は cwd がこのリポジトリの worktree の中か。
// 頭は、ours の cwd を持ち、matomezu.slice の外にいて、親がセッションでない物。移すのは頭と、頭と同じ cgroup にいる子孫
// （子孫のうち、テストの枠などすでに別の所に入った物は動かさない）
export function adoptPlan(procs: Proc[], ours: (cwd: string) => boolean): Move[] {
  const byPid = new Map(procs.map(p => [p.pid, p]))
  const children = new Map<number, Proc[]>()
  for (const p of procs) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p])
  const moves: Move[] = []
  for (const head of procs) {
    if (!isSession(head) || inMatomezu(head.cgroup) || !ours(head.cwd)) continue
    const parent = byPid.get(head.ppid)
    if (parent && isSession(parent)) continue
    const pids: number[] = []
    const walk = (p: Proc) => {
      if (p.cgroup === head.cgroup) pids.push(p.pid)
      for (const c of children.get(p.pid) ?? []) walk(c)
    }
    walk(head)
    moves.push({ unit: `matomezu-session-${head.pid}.scope`, pids })
  }
  return moves
}

// 移す物を、セッションの枠の下の新しい scope にする systemd の呼び出し
export const adoptCall = (move: Move): string[] => [
  "busctl",
  "--user",
  "call",
  "org.freedesktop.systemd1",
  "/org/freedesktop/systemd1",
  "org.freedesktop.systemd1.Manager",
  "StartTransientUnit",
  "ssa(sv)a(sa(sv))",
  move.unit,
  "fail",
  "3",
  "PIDs",
  "au",
  String(move.pids.length),
  ...move.pids.map(String),
  "Slice",
  "s",
  SLICES.sessions.slice,
  "OOMPolicy",
  "s",
  "continue",
  "0",
]

// 読める自分のプロセスの表（読めない物と、読むうちに終えた物は入れない）
function readProcs(): Proc[] {
  return procPids().flatMap(pid => {
    const stat = statOf(pid)
    const argv = argvOf(pid)
    const cwd = cwdOf(pid)
    const cgroup = procFile(pid, "cgroup")
    return stat && argv && cwd !== undefined && cgroup !== undefined
      ? [{ pid, ppid: stat.ppid, argv: argv.filter(Boolean), cwd, cgroup: cgroup.trim().split(":").slice(2).join(":") }]
      : []
  })
}

// cwd の git の共通のフォルダ（worktree どうしで同じ。git の外なら空）
const commonDir = (cwd: string) =>
  spawnSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
    encoding: "utf8",
  }).stdout?.trim() ?? ""

// このリポジトリの worktree で枠の外に動くセッションを、子ごとセッションの枠へ移す。移せなかった物を返す。
// 渡した pid が 1 つでも終えていると、その scope は作れない（短い子が多い）。表を読み直して 3 回までやり直す
function adopt(): string[] {
  if (!capUsable() || !prepareSlice("sessions")) return []
  const mine = commonDir(import.meta.dir)
  const seen = new Map<string, boolean>()
  const ours = (cwd: string) => {
    if (!seen.has(cwd)) seen.set(cwd, mine !== "" && commonDir(cwd) === mine)
    return seen.get(cwd) === true
  }
  let failed: string[] = []
  for (let round = 0; round < 3; round++) {
    failed = []
    for (const move of adoptPlan(readProcs(), ours)) {
      const [bin = "", ...args] = adoptCall(move)
      if (spawnSync(bin, args, { stdio: "ignore" }).status !== 0) failed.push(move.unit)
    }
    if (failed.length === 0) break
  }
  return failed
}

// 今と、ms ごとに、別のプロセスで --adopt を流す（重ならないように、前の回が終わるまで次を流さない）。
// codex には SessionStart のフックが無いので、長く動く物（scripts/dev.ts・scripts/tester.ts）がこれで拾う。使えない所では何もしない
export function adoptEvery(ms: number): void {
  if (!capUsable()) return
  let running = false
  const once = () => {
    if (running) return
    running = true
    spawn(process.execPath, [import.meta.path, "--adopt"], { stdio: ["ignore", "ignore", "inherit"] }).on(
      "close",
      () => {
        running = false
      },
    )
  }
  once()
  setInterval(once, ms)
}

// 流した出力から、止められた数（oom_kill）・自分の上限に達した回数（oom）と使ったメモリの最大
export function capResult(out: string): { peakMB: number; oomKill: number; oom: number; maxGB: number } | undefined {
  const m = new RegExp(`${MEM_CAP_MARK} peak=(\\d+)MB oom_kill=(\\d+) oom=(\\d+) max=(\\d+)GB`).exec(out)
  if (!m) return undefined
  return { peakMB: Number(m[1]), oomKill: Number(m[2]), oom: Number(m[3]), maxGB: Number(m[4]) }
}

if (import.meta.main) {
  const [first, ...rest] = process.argv.slice(2)
  if (first === "--prepare") {
    const name = rest[0]
    if (name !== "tests" && name !== "sessions") {
      console.error("bun scripts/mem-cap.ts --prepare <tests|sessions>")
      process.exit(2)
    }
    if (!capUsable() || !prepareSlice(name)) process.exit(1)
    console.log(scopeHead(name).join("\n"))
    process.exit(0)
  }
  // SessionStart のフックの標準出力は AI の文脈に入るので、何も書かない。移せなかったときだけ標準エラーに書き、セッションの起動は止めない
  if (first === "--adopt") {
    const failed = adopt()
    if (failed.length > 0) console.error(`メモリの枠へ移せなかった: ${failed.join(" ")}`)
    process.exit(0)
  }
  console.error("bun scripts/mem-cap.ts --prepare <tests|sessions> | --adopt")
  process.exit(2)
}
