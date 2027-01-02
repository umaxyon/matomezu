// 重いテストと参加する AI のセッションを、メモリの上限の中で動かす。上限を超えると、その中のプロセスだけが止められ、WSL などの機械の全体は落ちない。
// systemd のユーザーのスコープ（systemd-run --user --scope）を、上限を付けた枠（slice）に入れる。枠は 2 つで、どちらも matomezu.slice の下にあり、
// matomezu.slice が全体の合計を縛る。テストの枠（テスターと、テスターの外で流す全部のテストと、integration の常駐 scripts/integration-dev.ts）と、セッションの枠（AI のセッションと、そこから流す物）。
// テストの枠には CPU の上限も置き、機械のコアの 1/3 を、ほかの物（WSL なら Windows の側も）に残す（TESTS_CPU_SHARE）。
// セッションの scope には、1 つずつにもメモリとタスク数の上限を付ける（SLICES.sessions.scope）。1 つが暴走しても、枠を使い切る前にその中で止まる。
// 開発の常駐は、セッションの暴走に巻き込まれないように、matomezu.slice の外（RESIDENT_SLICE）の自分の scope に、メモリの上限を付けて置く。
// 枠の上限は、使う前に毎回 systemctl --user set-property --runtime で置く（/run に置かれ、機械を起動し直すと消える）。
// 段ごとの上限（capped の gb）は、枠の中で、その段だけが使い切らないように付ける。
// 使えない所（macOS・Windows・systemd の無い Linux）では、何も言わずに上限を付けずに流す。
// systemd のある Linux で上限を掛けられないとき（ユーザーの systemd が居ないなど）は、理由と直すコマンドを標準エラーに出し、上限を付けずに流す
// （プロセスごとに 1 度。30 秒ごとに流れる --adopt は出さない）。テスターは同じ文を報告にも載せる（scripts/tester.ts の uncapped）。
// Windows の bun test と queue-lock.ts の上限は scripts/win-job.ts。
// capped で流し終えたら、使ったメモリの最大と、止められた数と、自分の上限に達した回数を、標準エラーに 1 行（MEM_CAP_MARK で始まる）書く。
// 枠と段の上限は scripts のスクリプトが選び、手では選ばない（規約の「作業の進め方」の「テスト」）。
//   bun scripts/mem-cap.ts --prepare <枠>            枠の上限を置き、その枠で起こすときにコマンドの頭に付ける語を 1 行に 1 つ書く（scripts/relay-log/relay.sh がセッションを起こす前に使う）
//   bun scripts/mem-cap.ts --adopt                   このリポジトリの worktree で枠の外に動く AI のセッションを、子ごとセッションの枠へ移す（.claude/settings.json の SessionStart のフック）。
//                                                    枠の中の、上限の無いセッションの scope に上限を付け、main の開発の常駐が matomezu.slice の下にいれば外へ出す
// 上限に当たったときは、選ばれたプロセスだけを止める（OOMPolicy=continue）。既定の stop だと、同じ scope の全部が止まる（セッションから流したテストでセッションごと落ちる）
import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { cpus } from "node:os"
import { join } from "node:path"
import { commonDir, mainWorktree } from "./git-main"
import { argvOf, cwdOf, exeOf, procFile, procPids, residentOf, statOf } from "./proc"

export const MEM_CAP_MARK = "mem-cap:"

export const ALL = { slice: "matomezu.slice", gb: 34 }
export const SLICES = {
  tests: { slice: "matomezu-tests.slice", gb: 22 },
  // scope は、セッション 1 つの上限。小さいプロセスが増え続ける暴走は、メモリより先にタスク（プロセスとスレッド）の数で止まる
  sessions: { slice: "matomezu-sessions.slice", gb: 12, scope: { gb: 6, tasks: 2000 } },
} as const
type SliceName = keyof typeof SLICES

// テストの枠が使ってよいコアの割合。テスターは go test と e2e を同時に流すので、上限が無いと重なる間に全部のコアを使い切る
const TESTS_CPU_SHARE = 2 / 3

// 呼び出しが失敗した理由（1 行）。通れば undefined
function faultOf(bin: string, args: string[]): string | undefined {
  const r = spawnSync(bin, args, { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" })
  if (r.status === 0) return undefined
  return r.stderr?.trim().split("\n")[0] || r.error?.message || `${bin} が ${r.status ?? r.signal} で終わった`
}

let scope: { fault: string | undefined } | undefined
const scopeFault = () => {
  scope ??= { fault: faultOf("systemd-run", ["--user", "--scope", "--quiet", "true"]) }
  return scope.fault
}

export const capUsable = (): boolean => process.platform === "linux" && scopeFault() === undefined

// 枠 name に置く上限（systemctl set-property の値）。cores は機械のコアの数（bun test の中では availableParallelism が小さく出るので、cpus の数で数える）
export function sliceLimits(name: SliceName, cores: number): string[] {
  const mem = [`MemoryMax=${SLICES[name].gb}G`, "MemorySwapMax=0"]
  if (name !== "tests") return mem
  return [...mem, `CPUQuota=${Math.max(1, Math.floor(cores * TESTS_CPU_SHARE)) * 100}%`]
}

const setLimit = (unit: string, limits: string[]) =>
  faultOf("systemctl", ["--user", "set-property", "--runtime", unit, ...limits])

// 枠と、その上の matomezu.slice に上限を置く。置けなければその理由
const prepareFault = (name: SliceName): string | undefined =>
  setLimit(ALL.slice, [`MemoryMax=${ALL.gb}G`, "MemorySwapMax=0"]) ??
  setLimit(SLICES[name].slice, sliceLimits(name, cpus().length))

// 枠 name を使えない理由。使えれば undefined
const sliceFault = (name: SliceName): string | undefined => scopeFault() ?? prepareFault(name)

// 枠 name を使えるか（使える所で、上限を置けたか）
export const sliceReady = (name: SliceName): boolean => process.platform === "linux" && sliceFault(name) === undefined

// 上限を掛けられない理由 fault を、利用者に出す文にする。uid はユーザーの systemd が居ないときだけ渡し、起こすコマンドを添える
// （利用者の名前は出さず、数字の id で書く）。distro は WSL の中のときの、配布の名前
export function uncappedNotice(fault: string, o: { uid?: number; distro?: string } = {}): string {
  const lines = [`メモリの上限を掛けられないので、上限なしで流す（重なると機械ごと落ちるおそれがある）: ${fault}`]
  if (o.uid !== undefined) {
    const root = o.distro ? `wsl -d ${o.distro} -u root` : "sudo"
    lines.push(
      `ユーザーの systemd が動いていない。${o.distro ? "Windows の PowerShell で、" : ""}次の 2 つを順に流して直す:`,
      `  ${root} loginctl enable-linger ${o.uid}`,
      `  ${root} systemctl start user@${o.uid}.service`,
    )
  }
  lines.push("直したら、開発の常駐を起こし直す（上限なしで起きた常駐には、直しても上限が付かない）")
  return lines.join("\n")
}

// 理由 fault で掛けられなかったとき、利用者に出す文。掛けられるはずの所（systemd の動く Linux）でなければ undefined
function noticeOf(fault: string): string | undefined {
  if (!existsSync("/run/systemd/system")) return undefined
  const uid = process.getuid?.()
  // 機械の側の systemd に聞く（ユーザーの systemd が居なくても答える）
  const up = faultOf("systemctl", ["is-active", "--quiet", `user@${uid}.service`]) === undefined
  return uncappedNotice(fault, up ? {} : { uid, distro: process.env.WSL_DISTRO_NAME })
}

// 枠 name の上限を掛けられるはずの所で掛けられなければ、利用者に出す文
export function uncapped(name: SliceName): string | undefined {
  const fault = process.platform === "linux" ? sliceFault(name) : undefined
  return fault === undefined ? undefined : noticeOf(fault)
}

let told = false
// 枠 name を使えるか。使えるはずの所で使えなければ、プロセスごとに 1 度、標準エラーに出す
const readyOrTell = (name: SliceName): boolean => okOrTell(() => sliceFault(name))

function okOrTell(faultNow: () => string | undefined): boolean {
  if (process.platform !== "linux") return false
  const fault = faultNow()
  if (fault === undefined) return true
  const notice = told ? undefined : noticeOf(fault)
  if (notice) {
    told = true
    console.error(notice)
  }
  return false
}

// スコープの中の bash が、コマンドを流したあとに自分の cgroup の memory.peak と memory.events の oom_kill・oom を書く。
// oom_kill は中のプロセスが止められた数で、上の枠が埋まって止められた物も数える。oom は自分の上限に達した回数
const epilogue = (gb: number) =>
  `"$@"; s=$?; cg=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup); echo "${MEM_CAP_MARK} peak=$(( $(cat $cg/memory.peak 2>/dev/null || echo 0) / 1048576 ))MB oom_kill=$(awk '/^oom_kill /{print $2}' $cg/memory.events 2>/dev/null || echo 0) oom=$(awk '/^oom /{print $2}' $cg/memory.events 2>/dev/null || echo 0) max=${gb}GB" >&2; exit $s`

// cmd を、テストの枠の中で gb の上限を付けて流す形にする（使えない所では cmd のまま）。
// OOMPolicy=continue: 止めるのは上限を超えた時に選ばれたプロセスだけにし、残りの bash が記録を書けるようにする
export function capped(cmd: string[], gb: number, can = readyOrTell("tests")): string[] {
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

// scope 1 つに付ける上限
type ScopeLimit = { gb: number; tasks?: number }

// 上限 l を、systemd-run の -p と systemctl set-property に渡す形にする
const limitProps = (l: ScopeLimit): string[] => [
  `MemoryMax=${l.gb}G`,
  "MemorySwapMax=0",
  ...(l.tasks === undefined ? [] : [`TasksMax=${l.tasks}`]),
]

// slice の下の scope で起こすときに、コマンドの頭に付ける語
const scopeIn = (slice: string, limit?: ScopeLimit): string[] => [
  "systemd-run",
  "--user",
  "--scope",
  "--quiet",
  `--slice=${slice}`,
  ...["OOMPolicy=continue", ...(limit ? limitProps(limit) : [])].flatMap(p => ["-p", p]),
]

// 枠 name の中で起こすときに、コマンドの頭に付ける語
const scopeHead = (name: SliceName): string[] =>
  scopeIn(SLICES[name].slice, name === "sessions" ? SLICES.sessions.scope : undefined)

// 開発の常駐を置く所（systemd のユーザーの既定の枠）と上限
export const RESIDENT_SLICE = "app.slice"
export const RESIDENT_LIMIT: ScopeLimit = { gb: 3 }

// 開発の常駐を起こす cmd を、matomezu.slice の外の自分の scope で動かす形にする（使えない所では cmd のまま）
export function residentScope(cmd: string[], can = okOrTell(scopeFault)): string[] {
  if (!can) return cmd
  return [...scopeIn(RESIDENT_SLICE, RESIDENT_LIMIT), ...cmd]
}

// cmd を、枠 name の中で動かす形にする（使えない所では cmd のまま）
export function inSlice(cmd: string[], name: SliceName, can = readyOrTell(name)): string[] {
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

// ---- 動いているセッションと常駐を移す ----

// exe は実行ファイルの道（読めなければ無い）
export type Proc = { pid: number; ppid: number; argv: string[]; exe?: string; cwd: string; cgroup: string }
type Move = { unit: string; slice: string; limit: ScopeLimit; pids: number[] }

// 端末で動く AI のプログラムの、プロセスの名前（muse は muse-bin-<版> の実行ファイルを動かす）
const AI = /^(claude|codex|opencode|agy|grok|muse-bin-.*)$/
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
// grok は agent などの名前でも起こせる。agent はほかの製品も使う名前なので、実行ファイル（agent-host-<版>）で見分ける
const isAi = (p: Proc) => AI.test(baseName(p.argv[0] ?? "")) || baseName(p.exe ?? "").startsWith("agent-host-")
// AI のセッションの頭になるプロセス（AI のプログラムと、それを包む matomezu run）
export const isSession = (p: Proc) => isAi(p) || (baseName(p.argv[0] ?? "") === "matomezu" && p.argv[1] === "run")
const inMatomezu = (cgroup: string) => cgroup.split("/").includes(ALL.slice)

// procs から、移す物を決める。ours は cwd がこのリポジトリの worktree の中か。
// 頭は、ours の cwd を持ち、matomezu.slice の外にいて、親がセッションでない物。移すのは頭と、頭と同じ cgroup にいる子孫
// （子孫のうち、テストの枠などすでに別の所に入った物は動かさない）
// opencode の会話を動かすのは、どの画面もつなぐ 1 つの裏のサーバーで、最初の画面の子として起きる。会話ごとには分けられないので、その画面の scope に一緒に入れる
// （サーバーの cwd はホームなので、worktree の外の画面が起こしたサーバーは拾わない。そのサーバーで動く worktree の会話も、枠の外のまま。
// worktree の画面が起こした物も、拾う前に画面が閉じると拾えない）
export function adoptPlan(procs: Proc[], ours: (cwd: string) => boolean): Move[] {
  const byPid = new Map(procs.map(p => [p.pid, p]))
  const moves: Move[] = []
  for (const head of procs) {
    if (!isSession(head) || inMatomezu(head.cgroup) || !ours(head.cwd)) continue
    const parent = byPid.get(head.ppid)
    if (parent && isSession(parent)) continue
    const { slice, scope: limit } = SLICES.sessions
    moves.push({ unit: `matomezu-session-${head.pid}.scope`, slice, limit, pids: family(procs, head) })
  }
  return moves
}

// head と、head と同じ cgroup にいる子孫の pid
function family(procs: Proc[], head: Proc): number[] {
  const children = new Map<number, Proc[]>()
  for (const p of procs) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p])
  const pids: number[] = []
  const walk = (p: Proc) => {
    if (p.cgroup === head.cgroup) pids.push(p.pid)
    for (const c of children.get(p.pid) ?? []) walk(c)
  }
  walk(head)
  return pids
}

// procs から、matomezu.slice の外へ出す常駐を決める。home は main の開発の常駐の保管庫、homeOf はプロセスの保管庫（常駐でなければ undefined）。
// AI の会話の matomezu が常駐を起動すると（cmd/matomezu/serve_start.go の ensure）、その会話の scope に入り、会話の上限と暴走に巻き込まれる
export const residentPlan = (procs: Proc[], home: string, homeOf: (p: Proc) => string | undefined): Move[] =>
  procs
    .filter(p => inMatomezu(p.cgroup) && homeOf(p) === home)
    .map(p => ({
      unit: `matomezu-resident-${p.pid}.scope`,
      slice: RESIDENT_SLICE,
      limit: RESIDENT_LIMIT,
      pids: family(procs, p),
    }))

// 今ある cgroup の並びから、セッションの枠のすぐ下の、メモリの上限の無い scope の名前を選ぶ。maxOf は cgroup の memory.max
export function unlimitedSessions(cgroups: string[], maxOf: (cgroup: string) => string | undefined): string[] {
  const units = new Set<string>()
  for (const cgroup of new Set(cgroups)) {
    const parts = cgroup.split("/")
    const at = parts.indexOf(SLICES.sessions.slice) + 1
    const unit = parts[at]
    if (at > 0 && unit?.endsWith(".scope") && maxOf(parts.slice(0, at + 1).join("/")) === "max") units.add(unit)
  }
  return [...units]
}

// 移す物を、上限の付いた新しい scope にする systemd の呼び出し
export function adoptCall(move: Move): string[] {
  // 性質ごとの、名前・型・値（t は 64 ビットの数で、メモリはバイト）
  const props = [
    ["PIDs", "au", String(move.pids.length), ...move.pids.map(String)],
    ["Slice", "s", move.slice],
    ["OOMPolicy", "s", "continue"],
    ["MemoryMax", "t", String(move.limit.gb * 1024 ** 3)],
    ["MemorySwapMax", "t", "0"],
    ...(move.limit.tasks === undefined ? [] : [["TasksMax", "t", String(move.limit.tasks)]]),
  ]
  return [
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
    String(props.length),
    ...props.flat(),
    "0",
  ]
}

// 読める自分のプロセスの表（読めない物と、読むうちに終えた物は入れない）
export function readProcs(): Proc[] {
  return procPids().flatMap(pid => {
    const stat = statOf(pid)
    const argv = argvOf(pid)
    const exe = exeOf(pid)
    const cwd = cwdOf(pid)
    const cgroup = procFile(pid, "cgroup")
    return stat && argv && cwd !== undefined && cgroup !== undefined
      ? [
          {
            pid,
            ppid: stat.ppid,
            argv: argv.filter(Boolean),
            ...(exe ? { exe } : {}),
            cwd,
            cgroup: cgroup.trim().split(":").slice(2).join(":"),
          },
        ]
      : []
  })
}

// cwd の git の共通のフォルダ（worktree どうしで同じ。git の外なら空）
const repoOf = (cwd: string) => {
  try {
    return commonDir(cwd)
  } catch {
    return ""
  }
}

// main の開発の常駐の保管庫（main の worktree が無ければ undefined）
function devHome(): string | undefined {
  try {
    const main = mainWorktree(import.meta.dir)
    return main && join(main, ".dev-home")
  } catch {
    return undefined
  }
}

// 常駐のプロセスの保管庫（常駐でなければ undefined）
const homeOf = (p: Proc) => (p.argv[1] === "serve" ? residentOf(p.pid)?.home : undefined)

// procs のうち、main の開発の常駐
export function devResidents(procs: Proc[]): Proc[] {
  const home = devHome()
  return home ? procs.filter(p => homeOf(p) === home) : []
}

// このリポジトリの worktree で枠の外に動くセッションを、子ごとセッションの枠へ移し、main の開発の常駐を matomezu.slice の外へ出し、
// 上限の無いセッションの scope に上限を付ける。できなかった物を返す。
// 渡した pid が 1 つでも終えていると、その scope は作れない（短い子が多い）。表を読み直して 3 回までやり直す
function adopt(): string[] {
  if (!sliceReady("sessions")) return []
  const mine = repoOf(import.meta.dir)
  const seen = new Map<string, boolean>()
  const ours = (cwd: string) => {
    if (!seen.has(cwd)) seen.set(cwd, mine !== "" && repoOf(cwd) === mine)
    return seen.get(cwd) === true
  }
  const home = devHome()
  let failed: string[] = []
  for (let round = 0; round < 3; round++) {
    failed = []
    const procs = readProcs()
    for (const move of [...adoptPlan(procs, ours), ...(home ? residentPlan(procs, home, homeOf) : [])]) {
      const [bin = "", ...args] = adoptCall(move)
      if (spawnSync(bin, args, { stdio: "ignore" }).status !== 0) failed.push(move.unit)
    }
    if (failed.length === 0) break
  }
  const maxOf = (cgroup: string) => {
    try {
      return readFileSync(`/sys/fs/cgroup${cgroup}/memory.max`, "utf8").trim()
    } catch {
      return undefined
    }
  }
  const unlimited = unlimitedSessions(
    readProcs().map(p => p.cgroup),
    maxOf,
  )
  return [...failed, ...unlimited.filter(unit => setLimit(unit, limitProps(SLICES.sessions.scope)) !== undefined)]
}

// 今と、ms ごとに、別のプロセスで --adopt を流す（重ならないように、前の回が終わるまで次を流さない）。
// SessionStart のフックで拾うのは Claude Code だけなので、ほかの AI は、長く動く物（scripts/dev.ts・scripts/tester.ts）がこれで拾う。使えない所では何もしない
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
    if (!readyOrTell(name)) process.exit(1)
    console.log(scopeHead(name).join("\n"))
    process.exit(0)
  }
  // SessionStart のフックの標準出力は AI の文脈に入るので、何も書かない。移せなかったときだけ標準エラーに書き、セッションの起動は止めない
  if (first === "--adopt") {
    const failed = adopt()
    if (failed.length > 0) console.error(`メモリの枠へ移せなかったか、上限を付けられなかった: ${failed.join(" ")}`)
    process.exit(0)
  }
  console.error("bun scripts/mem-cap.ts --prepare <tests|sessions> | --adopt")
  process.exit(2)
}
