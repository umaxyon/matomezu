// 全部のテストを流す部品。テスター（tester.ts）と merge-request.ts が使う。
// テストは、テストを流す worktree（main の worktree の隣の matomezu-merge-queue）で、lint → typecheck → bun test を流し、
// どれも通れば go test と e2e を同時に流す（go が落ちたら e2e は止める）。落ちたテストは 1 回だけ流し直し、その結果（通れば揺れの疑い）を添えて返す。
// はじめの回の e2e の跡（e2e/.results の error-context などと json の報告）は、ログの置き場の e2e.results と e2e.first.json に残す。
// 直に流されたら、merge-request.ts で頼むよう促して終わる
import { execFileSync, spawn, spawnSync } from "node:child_process"
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { git, short } from "./git-main"
import { capped, capResult, inSlice } from "./mem-cap"
import { procFile } from "./proc"
import { loadNote, medians, pastRuns, ranOf, readSamples, startLoadRecord } from "./queue-load"
import {
  bunComplete,
  bunFailures,
  type Failure,
  goFailures,
  lintFailures,
  playwrightComplete,
  playwrightFailures,
  type StepResult,
  typecheckFailures,
} from "./step-failures"

// ソースから作る物。ブランチが作り直し忘れたときと、両側が変えたとき（マージした中身はどちらのソースから作った物とも違う）、重ねた物がソースと食い違うので作り直す
export const GENERATED = { path: "internal/engine/engine.js", script: "build:engine" }

// worktree で GENERATED を作り直す。log はその出力
export type Regenerate = (queue: string) => { ok: boolean; log: string }

// テストのログ・HISTORY・テスターの状態・merge-request.ts の印の置き場
export const queueDir = (common: string) => join(common, "merge-queue")
// merge-request.ts が確かめている印（requestsDir の下の <pid>.json）。pid は merge-request.ts のプロセス
export type Request = { branch: string; sha: string; worktree: string; pid: number; at: string }

export const requestsDir = (common: string) => join(queueDir(common), "requests")

// プロセス pid のコマンドの行（無ければ空）。Linux（WSL）は /proc から、/proc の無い macOS は ps で読む
function commandOf(pid: number): string {
  if (existsSync("/proc")) return procFile(pid, "cmdline") ?? ""
  const r = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" })
  return r.status === 0 ? r.stdout : ""
}

// pid が使い回されたほかのプロセスを、確かめていると見ない
const requesting = (r: Request) => commandOf(r.pid).includes("merge-request.ts")

// 確かめている印のファイル（<pid>.json）
const MARK = /^\d+\.json$/

// 確かめている頼み。プロセスの無い印は消す
export function queuedRequests(common: string, isAlive = requesting): Request[] {
  const dir = requestsDir(common)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(f => MARK.test(f))
    .flatMap(f => {
      const path = join(dir, f)
      try {
        const r = JSON.parse(readFileSync(path, "utf8")) as Request
        if (isAlive(r)) return [r]
      } catch {}
      rmSync(path, { force: true })
      return []
    })
}

// 全部のテストを 1 本ずつにするロック。テスターがテストを流す間と、queue-lock.ts が手で流す重いテストが取る
export const queueLock = (common: string) => join(common, "merge-queue.lock")

// GENERATED を package.json のスクリプトで作り直す。NODE_ENV は test/rules/workflow.test.ts の engine.js の見張りと同じ production で組む
export function regenerateWith(logs: string): Regenerate {
  return queue => {
    mkdirSync(logs, { recursive: true })
    const log = join(logs, "regenerate.log")
    const fd = openSync(log, "w")
    try {
      const out = { cwd: queue, stdio: ["ignore", fd, fd] as ("ignore" | number)[] }
      const ok =
        spawnSync("bun", ["install", "--frozen-lockfile"], out).status === 0 &&
        spawnSync("bun", ["run", GENERATED.script], { ...out, env: { ...process.env, NODE_ENV: "production" } })
          .status === 0
      return { ok, log }
    } finally {
      closeSync(fd)
    }
  }
}

// テストと lint が中身を読まないファイル（リポジトリからの相対）。足す・消す・名前を変えるのは、フォルダを歩くテストに当たりうるので含めない
export const UNREAD_BY_TESTS: RegExp[] = [
  /^\.claude\/.+\.md$/,
  /^docs\/.+\.md$/,
  /^conventions\/[^/]+\.md$/,
  /^(AGENT|CLAUDE|README)\.md$/,
]

// git diff --name-status の出力が、どれも UNREAD_BY_TESTS の中身の直し（M）か（差分が無ければ、変わる物が無いので true）
export function unreadByTests(nameStatus: string): boolean {
  return nameStatus
    .split("\n")
    .filter(Boolean)
    .every(row => {
      const [status, path, ...rest] = row.split("\t")
      return status === "M" && rest.length === 0 && UNREAD_BY_TESTS.some(p => p.test(path ?? ""))
    })
}

// ---- テストを流す ----

// 流した終わり。signal は、シグナルで止められたときのシグナル（code は null）
export type Ran = { code: number | null; signal: NodeJS.Signals | null }

// stop が来たら、子とその下（playwright のワーカーや、それが立てた常駐）をまとめて止める
export async function run(
  cmd: string[],
  cwd: string,
  log: string,
  env: Record<string, string> = {},
  stop?: AbortSignal,
): Promise<number> {
  const r = await runFull(cmd, cwd, log, env, stop)
  return r.code ?? 1
}

// run と同じく流し、シグナルで止められたかも返す
export async function runFull(
  cmd: string[],
  cwd: string,
  log: string,
  env: Record<string, string> = {},
  stop?: AbortSignal,
): Promise<Ran> {
  const fd = openSync(log, "w")
  try {
    const [bin = "", ...args] = cmd
    const child = spawn(bin, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", fd, fd],
      detached: stop !== undefined,
    })
    const kill = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM")
      } catch {}
    }
    stop?.addEventListener("abort", kill, { once: true })
    if (stop?.aborted) kill()
    try {
      return await new Promise(res => child.on("close", (code, signal) => res({ code, signal })))
    } finally {
      stop?.removeEventListener("abort", kill)
    }
  } finally {
    closeSync(fd)
  }
}

export type Step = {
  step: string
  cmd: string[]
  // root はテストを流した worktree
  failures: (out: string, logs: string, root: string) => Failure[]
  // 読み取った落ちが全部か（集計と合うか）。合わなければ流し直さない
  complete?: (out: string, logs: string, failures: Failure[]) => boolean
  // 落ちたテストだけを流し直すコマンド。無ければ流し直さない
  rerun?: (failures: Failure[]) => string[][] | undefined
  // 落ちたら、流し直す前に、はじめの回の跡（次に流すと上書きされる物）を logs に写す。外されたブランチが原因を調べるのに使う
  keep?: (queue: string, logs: string) => void
  env?: (logs: string) => Record<string, string>
  // メモリの上限（GB）。超えたら止めて落ちとし、流し直さない（scripts/mem-cap.ts）
  memGB?: number
  // 段を流すのに要る物がマシンに無かったときの、直し方の文（コードの落ちでないので流しきれなかった段とする）。あれば undefined でない
  missing?: (out: string) => string | undefined
}

// 段のコマンドはテストの枠で流す。memGB のある段はその上限も付ける（scripts/mem-cap.ts）。
// 呼んだ側のセッションの枠で流すと、typecheck がセッションの枠の上限で止められる
export const stepCmd = (s: Step, cmd: string[]): string[] =>
  s.memGB === undefined ? inSlice(cmd, "tests") : capped(cmd, s.memGB)

// go と e2e は同時に流れ、同じテストの枠（scripts/mem-cap.ts の SLICES.tests）に merge-request.ts の確かめも入る。
// 2 つを足して、枠に確かめの分が残るようにする。どちらも、流した記録（mem-cap.ts の peak）の峰の 1.5 倍ほど
export const GO_MEM_GB = 8
export const E2E_MEM_GB = 8

const pwJson = (logs: string, step: string) => join(logs, `${step}.json`)
// e2e の止まった所（scripts/e2e-stopped-at.ts が、落ちたテストの「ファイル:行」から止まった所の 1 行を引く形で書く）
const stoppedJson = (logs: string, step: string) => join(logs, `${step}.stopped-at.json`)
const readPwJson = (logs: string) => (existsSync(pwJson(logs, "e2e")) ? readFileSync(pwJson(logs, "e2e"), "utf8") : "")

// 軽い順。どれも通ったときだけ go と同時に E2E を流す
// lint と typecheck のコマンド。merge-request.ts の確かめも同じ物を流す
export const LINT = ["bun", "run", "lint", "--reporter=github"]
export const TYPECHECK = ["bun", "run", "typecheck"]

// 落ちた Go のテストを、パッケージごとに流し直すコマンド（テストの外の落ちがあれば流し直さない）
const goRerun = (fs: Failure[]): string[][] | undefined => {
  if (fs.some(f => f.title === "")) return undefined
  const byPkg = new Map<string, Failure[]>()
  for (const f of fs) byPkg.set(f.where, [...(byPkg.get(f.where) ?? []), f])
  return [...byPkg].map(([pkg, list]) => [
    "go",
    "test",
    "-json",
    pkg,
    "-run",
    `^(${list.map(f => f.title).join("|")})$`,
  ])
}

// storage を PostgreSQL のデータベースでも流す（PostgreSQL のサーバーか Docker が要る。テストが Docker のコンテナで立てる）。
// コンテナのメモリはテストの枠の外で、テストが上限を付ける（1GB）
export const GO_POSTGRES_MEM_GB = 2
const goPostgresStep: Step = {
  step: "go-postgres",
  cmd: ["go", "test", "-json", "./internal/storage"],
  memGB: GO_POSTGRES_MEM_GB,
  env: () => ({ MATOMEZU_TEST_STORE: "postgres" }),
  // 文は internal/storage/store_test.go の startTestPGInDocker が出す物
  missing: out =>
    out.includes("Docker is not running")
      ? "Docker Desktop が立っていない。立ててから流し直す"
      : out.includes("the tests do not pull it")
        ? "PostgreSQL の Docker のイメージが無い。docker pull postgres:17 を打ってから流し直す"
        : undefined,
  failures: out => goFailures(out).map(f => ({ ...f, step: "go-postgres" })),
  rerun: goRerun,
}

const LIGHT_STEPS: Step[] = [
  { step: "lint", cmd: LINT, failures: (out, _logs, root) => lintFailures(out, root) },
  { step: "typecheck", cmd: TYPECHECK, failures: typecheckFailures },
  {
    step: "unit",
    cmd: ["bun", "test"],
    failures: bunFailures,
    complete: (out, _logs, failures) => bunComplete(out, failures),
    rerun: fs =>
      fs.every(f => f.where !== "") ? [["bun", "test", ...new Set(fs.map(f => `./${f.where}`))]] : undefined,
  },
  goPostgresStep,
]

const goStep: Step = {
  step: "go",
  cmd: ["go", "test", "-json", "./..."],
  memGB: GO_MEM_GB,
  failures: goFailures,
  rerun: goRerun,
}

// レポーター（list・止まった所・json）は playwright.config.ts が決める。json は PLAYWRIGHT_JSON_OUTPUT_FILE を置いたときに足す
const E2E = ["bunx", "playwright", "test"]

export const e2eStep: Step = {
  step: "e2e",
  cmd: E2E,
  memGB: E2E_MEM_GB,
  failures: (_out, logs) => playwrightFailures(readPwJson(logs)),
  complete: (_out, logs, failures) => playwrightComplete(readPwJson(logs), failures),
  rerun: fs => (fs.every(f => f.where !== "") ? [[...E2E, ...fs.map(f => f.where)]] : undefined),
  keep: (queue, logs) => {
    const results = join(queue, "e2e", ".results")
    if (existsSync(results)) cpSync(results, join(logs, "e2e.results"), { recursive: true })
    if (existsSync(pwJson(logs, "e2e"))) copyFileSync(pwJson(logs, "e2e"), pwJson(logs, "e2e.first"))
    if (existsSync(stoppedJson(logs, "e2e"))) copyFileSync(stoppedJson(logs, "e2e"), stoppedJson(logs, "e2e.first"))
  },
  env: logs => ({
    PLAYWRIGHT_JSON_OUTPUT_FILE: pwJson(logs, "e2e"),
    PLAYWRIGHT_JSON_OUTPUT_NAME: pwJson(logs, "e2e"),
    MATOMEZU_E2E_STOPPED_AT: stoppedJson(logs, "e2e"),
  }),
}

// 落ちた段が止められた（流しきれなかった）理由。止められていなければ undefined。
// シグナルで止められた（終わりのコードが 128 を超える物も。mem-cap.ts の capped と typecheck.ts は、止められた子のシグナルをコードで返す）と、メモリの上限。
// メモリは、段の上限に達したのか、上の枠（テストの枠など）が埋まったのかを分ける
export function stoppedOf(ran: Ran, out: string): string | undefined {
  const cap = capResult(out)
  if (cap && cap.oomKill > 0)
    return cap.oom > 0
      ? `メモリの上限（${cap.maxGB}GB）を超えたので止められた`
      : `上の枠のメモリが埋まったので止められた（段の上限 ${cap.maxGB}GB には達していない）`
  if (ran.signal) return `シグナル ${ran.signal} で止められた`
  if (ran.code !== null && ran.code > 128) return `シグナル ${ran.code - 128} で止められた`
  return undefined
}

// 普通に終わって落ちたのに、落ちたテストを読めない段の落ち（段ごとの落ちとして、bisect で落としたマージを決める）
export const UNREAD = "落ちたテストを読めない"
export const unreadFailure = (step: string): Failure => ({ step, where: "", title: UNREAD })

// 落ちたテストは 1 回だけ流し直す。流し直して通っても落ちとし、rerun に流し直した結果を返す。
// 止められたら（stoppedOf）か、流すのに要る物が無ければ（missing）、落ちたテストを返さずに unrun に理由を返す。普通に終わって読めなければ、段の落ち（unreadFailure）を返し、流し直さない。
// stop で止められたら、流し直さずに落ちとして返す（呼んだ側が捨てる）
export async function runStep(s: Step, queue: string, logs: string, stop?: AbortSignal): Promise<StepResult> {
  const log = join(logs, `${s.step}.log`)
  const env = s.env?.(logs) ?? {}
  const result = (r: Omit<StepResult, "step">): StepResult => ({ step: s.step, ...r })
  const cmdOf = (cmd: string[]) => stepCmd(s, cmd)
  const ran = await runFull(cmdOf(s.cmd), queue, log, env, stop)
  if (ran.code === 0) return result({ ok: true, failures: [], log, rerun: "none" })
  if (stop?.aborted) return result({ ok: false, failures: [], log, rerun: "none" })
  const out = readFileSync(log, "utf8")
  const unrun = stoppedOf(ran, out) ?? s.missing?.(out)
  if (unrun !== undefined) return result({ ok: false, failures: [], log, rerun: "none", unrun })
  const failures = s.failures(out, logs, queue)
  if (failures.length === 0) return result({ ok: false, failures: [unreadFailure(s.step)], log, rerun: "none" })
  const whole = failures.length > 0 && (s.complete?.(out, logs, failures) ?? true)
  const reruns = whole ? s.rerun?.(failures) : undefined
  s.keep?.(queue, logs)
  if (!reruns) return result({ ok: false, failures, log, rerun: "none" })
  for (const [i, cmd] of reruns.entries()) {
    const again = join(logs, `${s.step}.rerun${i}.log`)
    if ((await run(cmdOf(cmd), queue, again, env)) !== 0) {
      const still = s.failures(readFileSync(again, "utf8"), logs, queue)
      return result({ ok: false, failures: still.length > 0 ? still : failures, log: again, rerun: "failed" })
    }
  }
  return result({ ok: false, failures, log, rerun: "passed" })
}

// 軽い物は全部流して落ちた所をまとめて返す。go はいつも流し、軽い物がどれも通れば、go と同時に e2e を流す。
// go が落ちたら e2e を止めて、e2e の結果は返さない
// testAll が流す段（テストが作り物を渡す）
export type Steps = {
  install: string[]
  light: Step[]
  go: Step
  e2e: Step
}

export const STEPS: Steps = {
  install: ["bun", "install", "--frozen-lockfile"],
  light: LIGHT_STEPS,
  go: goStep,
  e2e: e2eStep,
}

export async function testAll(queue: string, logs: string, steps: Steps = STEPS): Promise<StepResult[]> {
  keepEarlier(logs)
  mkdirSync(logs, { recursive: true })
  if ((await run(steps.install, queue, join(logs, "install.log"))) !== 0)
    return [
      {
        step: "install",
        ok: false,
        failures: [],
        log: join(logs, "install.log"),
        rerun: "none",
        unrun: "bun install が落ちた",
      },
    ]
  const results: StepResult[] = []
  for (const s of steps.light) results.push(await runStep(s, queue, logs))
  const stopRecord = startLoadRecord(join(logs, LOAD_LOG), worktreesOf(queue))
  try {
    if (!results.every(r => r.ok)) return [...results, await runStep(steps.go, queue, logs)]
    const stop = new AbortController()
    const e2e = runStep(steps.e2e, queue, logs, stop.signal)
    const go = await runStep(steps.go, queue, logs)
    if (!go.ok) {
      stop.abort()
      await e2e
      return [...results, go]
    }
    return [...results, go, withLoadNotes(await e2e, logs)]
  } finally {
    stopRecord()
  }
}

const LOAD_LOG = "load.log"

// 同じ置き場で前に流した回（同じ sha を流し直した回）の跡は、上書きせずに earlier-<時刻> へ移す
function keepEarlier(logs: string): void {
  if (!existsSync(logs)) return
  const files = readdirSync(logs).filter(f => !f.startsWith("earlier-"))
  if (files.length === 0) return
  const to = join(logs, `earlier-${new Date().toISOString().replace(/[:.]/g, "-")}`)
  mkdirSync(to)
  for (const f of files) renameSync(join(logs, f), join(to, f))
}

function worktreesOf(dir: string): string[] {
  try {
    return execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: dir, encoding: "utf8" })
      .split("\n")
      .filter(l => l.startsWith("worktree "))
      .map(l => l.slice("worktree ".length))
  } catch {
    return []
  }
}

// e2e の落ちに、落ちた時の遅れと重かった worktree（はじめの回の報告と、ログの置き場の下の前の回で測る）と、はじめの回で止まった所を添える
function withLoadNotes(r: StepResult, logs: string): StepResult {
  if (r.failures.length === 0) return r
  try {
    const first = join(logs, "e2e.first.json")
    const run = ranOf(existsSync(first) ? readFileSync(first, "utf8") : readPwJson(logs))
    const base = medians(pastRuns(dirname(logs)))
    const samples = readSamples(join(logs, LOAD_LOG))
    const stopped = readStopped(logs)
    return {
      ...r,
      failures: r.failures.map(f => {
        const note = loadNote(f.where, run, base, samples) + stoppedNote(f.where, stopped)
        return note === "" ? f : { ...f, note }
      }),
    }
  } catch {
    return r
  }
}

// はじめの回の、落ちたテストの「ファイル:行」から止まった所の 1 行を引く表（無ければ空）
function readStopped(logs: string): Record<string, string> {
  const first = stoppedJson(logs, "e2e.first")
  const file = existsSync(first) ? first : stoppedJson(logs, "e2e")
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

// 落ちた所 where の、止まった所の一言（表に無ければ空）
export const stoppedNote = (where: string, stopped: Record<string, string>): string =>
  stopped[where] === undefined ? "" : `（止まった所 ${stopped[where]}）`

export function ensureQueue(main: string, queue: string): void {
  if (existsSync(join(queue, ".git"))) return
  git(main, "worktree", "add", "--detach", queue, "HEAD")
}

// 頼み・main を進めた事・赤くなった事などの履歴（queueDir の中。1 行はタブで区切った 時刻・ブランチ・sha・行き先・理由）
export const HISTORY = "history.tsv"

// HISTORY に 1 行を足す（時刻・ブランチ・sha・起きた事・添える一言）
export function appendHistory(common: string, at: Date, name: string, sha: string, kind: string, why = ""): void {
  mkdirSync(queueDir(common), { recursive: true })
  appendFileSync(join(queueDir(common), HISTORY), `${[at.toISOString(), name, short(sha), kind, why].join("\t")}\n`)
}

// main は main を checkout している worktree、queue はテストを流す worktree、addr は作り直す開発の常駐の待ち受け、logs はログの置き場
export type Options = {
  main: string
  queue: string
  addr: string
  logs: string
  rebuild: boolean
  push: boolean
}

// 出力は、流しに来た merge-request.ts が頼んだ側に出す
if (import.meta.main) {
  console.log(
    "ブランチはマージ用ブランチ integration へ入れる。\n次: main を取り込み、bun scripts/merge-request.ts --ticket <M-xxxx|none> で頼む",
  )
  process.exit(2)
}
