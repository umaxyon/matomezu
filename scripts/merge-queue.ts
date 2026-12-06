// 全部のテストを流す部品と、main を進めて開発の常駐を作り直す部品。テスター（tester.ts）と merge-request.ts が使う。
// テストは、テストを流す worktree（main の worktree の隣の matomezu-merge-queue）で、lint → typecheck → bun test を流し、
// どれも通れば go test と e2e を同時に流す（go が落ちたら e2e は止める）。落ちたテストは 1 回だけ流し直し、その結果（通れば揺れの疑い）を添えて返す。
// はじめの回の e2e の跡（e2e/.results の error-context などと json の報告）は、ログの置き場の e2e.results と e2e.first.json に残す。
// main が進んだら、入った差分で、bun install・web/dist のビルド・Go の常駐の入れ替え・Claude Code のプラグインのキャッシュの入れ直しを決めて行う（rebuild）。
// 直に流されたら、merge-request.ts で頼むよう促して終わる
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, posix, relative, resolve, sep } from "node:path"
import { e2eReads } from "./e2e-reads"
import { goBuild } from "./go-build"
import { capped, capResult } from "./mem-cap"
import { stampPlugin } from "./plugin-stamp"
import { loadNote, medians, pastRuns, ranOf, readSamples, startLoadRecord } from "./queue-load"

// ソースから作る物。ブランチが作り直し忘れたときと、両側が変えたとき（マージした中身はどちらのソースから作った物とも違う）、重ねた物がソースと食い違うので作り直す
export const GENERATED = { path: "internal/engine/engine.js", script: "build:engine" }

// worktree で GENERATED を作り直す。log はその出力
export type Regenerate = (queue: string) => { ok: boolean; log: string }

const MAX_STARTS = 3

export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

// リポジトリの共通の git の置き場（どの worktree から見ても同じ）
export const commonDir = (dir: string) => resolve(dir, git(dir, "rev-parse", "--git-common-dir"))
// テストのログ・HISTORY・テスターの状態・merge-request.ts の印の置き場
export const queueDir = (common: string) => join(common, "merge-queue")
// merge-request.ts が確かめている印（requestsDir の下の <pid>.json）。pid は merge-request.ts のプロセス
export type Request = { branch: string; sha: string; worktree: string; pid: number; at: string }

export const requestsDir = (common: string) => join(queueDir(common), "requests")

// プロセス pid のコマンドの行（無ければ空）。Linux（WSL）は /proc から、/proc の無い macOS は ps で読む
function commandOf(pid: number): string {
  if (existsSync("/proc")) {
    try {
      return readFileSync(`/proc/${pid}/cmdline`, "utf8")
    } catch {
      return ""
    }
  }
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

function gitOk(dir: string, ...args: string[]): boolean {
  return spawnSync("git", args, { cwd: dir, stdio: "ignore" }).status === 0
}

export const short = (sha: string) => sha.slice(0, 8)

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

// from から to への差分が、テストの結果を変えない物だけか

// ---- 流す物を選ぶ ----

// 前に全部を流して通ってから、この時間がたったあとの回は、全部を流す
export const FULL_RUN_EVERY_MS = 5 * 60 * 60 * 1000
// 全部を流して通った回の始まりの時刻（ISO）を書くファイル（キューのログの置き場の中）
export const FULL_RUN = "full-run"

// 流す物。lint・typecheck・unit・go はいつも流す（go の中は Go のテストのキャッシュが選ぶ）。
// e2e: e2e を流すか。net: ホストをまたぐテスト（Go の crossesHosts(t) と e2e の @net）を流すか。full: 全部を流す回か。
// normal: 全部を流す回で、ふだんの回なら流した物（ふだんは外すテストだけが落ちたかを見分ける）
export type Plan = { e2e: boolean; net: boolean; full: boolean; normal?: Selected }
export type Selected = { e2e: boolean; net: boolean }

// ホストをまたぐテストに関わるファイルか（リポジトリからの相対）
export type NetTouch = (path: string) => boolean

// 差分（git diff --name-status）から、流す物を決める。
// e2e は、どの行も中身の直し（M）で、テストの読まない md か e2e の読まない scripts/・test/ の物なら流さない（足す・消す・名前を変えるのは流す）。
// net は、ホストをまたぐテストに関わるファイルが変わったら（足す・消す・名前を変えるも）流す
export function stepsFor(nameStatus: string, readByE2e: ReadonlySet<string>, netTouch: NetTouch): Selected {
  const rows = nameStatus
    .split("\n")
    .filter(Boolean)
    .map(r => r.split("\t"))
  const unreadByE2e = (p: string) =>
    UNREAD_BY_TESTS.some(r => r.test(p)) || (/^(scripts|test)\//.test(p) && !readByE2e.has(p))
  return {
    e2e: !rows.every(([status, path, ...rest]) => status === "M" && rest.length === 0 && unreadByE2e(path ?? "")),
    net: rows.some(([, ...paths]) => paths.some(netTouch)),
  }
}

// dir（リポジトリからの相対）の下で、名前が name に合い中身が mark に合うファイル
function marked(root: string, dir: string, name: RegExp, mark: RegExp): string[] {
  if (!existsSync(join(root, dir))) return []
  return (readdirSync(join(root, dir), { recursive: true }) as string[])
    .map(n => `${dir}/${n.split(sep).join("/")}`)
    .filter(rel => name.test(rel) && mark.test(readFileSync(join(root, rel), "utf8")))
}

// e2e の @net のテストが確かめる画面
export const NET_SCREEN = "web/src/plugins/network/"

// ホストをまたぐテストに関わるファイル: 印の付いたテストのファイル（Go の crossesHosts(t) と e2e の @net）と、
// 印の付いた Go のテストのあるパッケージと、それが import するモジュールの中のパッケージの Go のソース（テストでない物）と、NET_SCREEN の下
export function netTouchOf(root: string): NetTouch {
  const goTests = marked(root, "internal", /_test\.go$/, /^\s*crossesHosts\(t\)$/m)
  const tests = new Set([...goTests, ...marked(root, "e2e", /\.spec\.ts$/, /tag: "@net"/)])
  const goMod = join(root, "go.mod")
  const module = existsSync(goMod) ? /^module (\S+)$/m.exec(readFileSync(goMod, "utf8"))?.[1] : undefined
  const packages = new Set(goTests.map(p => posix.dirname(p)))
  if (module)
    for (const p of goTests)
      for (const m of readFileSync(join(root, p), "utf8").matchAll(/"([^"\s]+)"/g)) {
        const path = m[1] ?? ""
        if (path.startsWith(`${module}/`)) packages.add(path.slice(module.length + 1))
      }
  const source = (p: string) => p.endsWith(".go") && !p.endsWith("_test.go") && packages.has(posix.dirname(p))
  return p => tests.has(p) || source(p) || p.startsWith(NET_SCREEN)
}

// 前に全部を流して通った回（logs の FULL_RUN）から FULL_RUN_EVERY_MS がたったか（一度も無ければ、たったとする）
export function fullRunDue(logs: string, now: Date): boolean {
  const file = join(logs, FULL_RUN)
  if (!existsSync(file)) return true
  const at = Date.parse(readFileSync(file, "utf8").trim())
  return !(now.getTime() - at < FULL_RUN_EVERY_MS)
}

// base に tip を重ねた回に流す物
export function planFor(queue: string, logs: string, base: string, tip: string, now: Date): Plan {
  const normal = stepsFor(git(queue, "diff", "--name-status", base, tip), e2eReads(queue), netTouchOf(queue))
  return fullRunDue(logs, now) ? { e2e: true, net: true, full: true, normal } : { ...normal, full: false }
}

// 印の付いたテスト: Go は crossesHosts(t) のある Test 関数の名前、e2e は @net のある spec（e2e/ からの相対）
export type NetTests = { go: ReadonlySet<string>; e2e: ReadonlySet<string> }

export function netTestsOf(root: string): NetTests {
  const go = marked(root, "internal", /_test\.go$/, /^\s*crossesHosts\(t\)$/m).flatMap(p =>
    [...readFileSync(join(root, p), "utf8").matchAll(/^func (Test\w+)\(t \*testing\.T\) \{\n[\s\S]*?^\}$/gm)]
      .filter(m => /^\s*crossesHosts\(t\)$/m.test(m[0]))
      .map(m => m[1] ?? ""),
  )
  const e2e = marked(root, "e2e", /\.spec\.ts$/, /tag: "@net"/).map(p => p.slice("e2e/".length))
  return { go: new Set(go), e2e: new Set(e2e) }
}

// 落ちたテストが、どれもふだんの回なら流さなかった物なら、その落ちを返す（ほかの落ちや、読み取れない落ちがあれば undefined）
export function beyondNormal(results: StepResult[], normal: Selected, net: NetTests): Failure[] | undefined {
  const beyond = (f: Failure) => {
    if (f.step === "e2e")
      return !normal.e2e || (!normal.net && f.where !== "" && net.e2e.has(f.where.replace(/:\d+$/, "")))
    if (f.step === "go") return !normal.net && f.title !== "" && net.go.has(f.title)
    return false
  }
  const failed = results.filter(r => !r.ok)
  if (failed.length === 0 || failed.some(r => r.failures.length === 0)) return undefined
  const failures = failed.flatMap(r => r.failures)
  return failures.every(beyond) ? failures : undefined
}

// main を進める所（ff・push・作り直し）を 1 本ずつにするロック。テストのロック（queueLock）とは別。
// restart-subs.ts も取り、作り直しの間にサブを出直させない
export const mainLock = (common: string) => join(common, "merge-queue-main.lock")

// mainLock を持って fn を流す
export const withMainLock = <T>(common: string, fn: () => T | Promise<T>): Promise<T> => withLock(mainLock(common), fn)

// ロックのファイル lock を持って fn を流す。flock の子がこちらの標準入力が閉じるまで持つので、このプロセスが落ちてもロックは外れる
export async function withLock<T>(lock: string, fn: () => T | Promise<T>): Promise<T> {
  const holder = spawn("flock", [lock, "-c", "echo; cat"], { stdio: ["pipe", "pipe", "ignore"] })
  const exited = new Promise<void>(res => holder.once("close", () => res()))
  await new Promise<void>((res, rej) => {
    holder.stdout.once("data", () => res())
    holder.once("error", rej)
    holder.once("close", code => rej(new Error(`flock がロックを取れなかった（終了コード ${code}）`)))
  })
  try {
    return await fn()
  } finally {
    holder.stdin.end()
    await exited
  }
}

// main を checkout している worktree で main を tip まで進める。main が base から動いていれば moved、
// 追跡するファイルに未コミットがあれば dirty、ほかの理由で進められなければ failed
export function fastForward(main: string, base: string, tip: string): "done" | "moved" | "dirty" | "failed" {
  if (git(main, "rev-parse", "refs/heads/main") !== base) return "moved"
  if (git(main, "status", "--porcelain", "--untracked-files=no") !== "") return "dirty"
  if (gitOk(main, "merge", "-q", "--ff-only", tip)) return "done"
  return git(main, "rev-parse", "refs/heads/main") === base ? "failed" : "moved"
}

// main を origin へ push する。失敗したら理由の 1 行
export function pushMain(main: string): { ok: true } | { ok: false; why: string } {
  const r = spawnSync("git", ["push", "-q", "origin", "main"], { cwd: main, encoding: "utf8" })
  if (r.status === 0) return { ok: true }
  return { ok: false, why: (r.stderr || r.stdout || `終了コード ${r.status}`).trim().split("\n")[0] ?? "" }
}

// ---- テストの結果を読む ----

// note は落ちに添える一言（e2e の落ちた時の遅れと重かった所）
export type Failure = { step: string; where: string; title: string; note?: string }
// rerun は落ちたテストを流し直した結果（流し直さなかったら none）
export type StepResult = {
  step: string
  ok: boolean
  failures: Failure[]
  log: string
  rerun: "none" | "passed" | "failed"
}

// bun test の出力から落ちたテスト（where はテストのファイル）
export function bunFailures(out: string): Failure[] {
  let file = ""
  const failures: Failure[] = []
  for (const line of out.split("\n")) {
    const header = /^(\S+\.test\.tsx?):$/.exec(line)
    if (header) file = header[1] ?? ""
    const fail = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/.exec(line)
    if (fail) failures.push({ step: "unit", where: file, title: fail[1] ?? "" })
  }
  return failures
}

// go test -json の出力から落ちたテスト（where はパッケージ。title が空なのはテストの外での落ち＝ビルドの失敗など）
export function goFailures(out: string): Failure[] {
  const failures: Failure[] = []
  const failedTests = new Set<string>()
  for (const line of out.split("\n")) {
    if (!line.startsWith("{")) continue
    let e: { Action?: string; Package?: string; Test?: string }
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e.Action !== "fail" || !e.Package) continue
    if (e.Test) {
      // サブテストは親のテストで流し直す
      const top = e.Test.split("/")[0] ?? e.Test
      const key = `${e.Package} ${top}`
      if (!failedTests.has(key)) failures.push({ step: "go", where: e.Package, title: top })
      failedTests.add(key)
    } else if (![...failedTests].some(k => k.startsWith(`${e.Package} `))) {
      failures.push({ step: "go", where: e.Package, title: "" })
    }
  }
  return failures
}

// bun test の集計と読み取った落ちが合い、テストの外の誤りが無いか（合わなければ流し直さない）
export function bunComplete(out: string, failures: Failure[]): boolean {
  const fail = /^\s*(\d+) fail$/m.exec(out)
  return !/^\s*\d+ errors?$/m.test(out) && Number(fail?.[1] ?? -1) === failures.length
}

type PwSpec = { title: string; file: string; line: number; tests: { status: string }[] }
type PwSuite = { title: string; specs?: PwSpec[]; suites?: PwSuite[] }

// playwright の json の報告から落ちたテスト（where は e2e のファイルと行）
export function playwrightFailures(json: string): Failure[] {
  let report: { suites?: PwSuite[]; errors?: { message?: string }[] }
  try {
    report = JSON.parse(json)
  } catch {
    return [{ step: "e2e", where: "", title: "no report" }]
  }
  const failures: Failure[] = []
  const walk = (suite: PwSuite, path: string[]) => {
    for (const spec of suite.specs ?? [])
      if (spec.tests.some(t => t.status === "unexpected"))
        failures.push({ step: "e2e", where: `${spec.file}:${spec.line}`, title: [...path, spec.title].join(" > ") })
    for (const s of suite.suites ?? []) walk(s, [...path, s.title])
  }
  for (const s of report.suites ?? []) walk(s, [])
  if (failures.length === 0 && (report.errors?.length ?? 0) > 0)
    failures.push({ step: "e2e", where: "", title: report.errors?.[0]?.message?.split("\n")[0] ?? "error" })
  return failures
}

// playwright の集計と読み取った落ちが合い、テストの外の誤りが無いか（合わなければ流し直さない）
export function playwrightComplete(json: string, failures: Failure[]): boolean {
  try {
    const report = JSON.parse(json) as { stats?: { unexpected?: number }; errors?: unknown[] }
    return (report.errors?.length ?? 0) === 0 && report.stats?.unexpected === failures.length
  } catch {
    return false
  }
}

// lint と typecheck の出力から、誤りの行を少し
// biome の github の報告（--reporter=github）の誤り。見分けはファイル（root からの相対）と、規則と誤りの文（行は持たない。ほかの変更でずれる）
export function lintFailures(out: string, root: string): Failure[] {
  const found = new Map<string, Failure>()
  for (const l of out.split("\n")) {
    const m = /^::error title=([^,]*),file=([^,]*),.*?::(.*)$/.exec(l.trim())
    if (!m) continue
    const f = {
      step: "lint",
      where: relative(root, m[2] ?? "")
        .split(sep)
        .join("/"),
      title: `${m[1]} ${m[3]}`,
    }
    found.set(describe(f), f)
  }
  return [...found.values()]
}

// tsc の誤り（file(行,列): error TSxxxx: 文 か file:行:列 - error TSxxxx: 文）。見分けはファイルと誤りの文（行は持たない）
export function typecheckFailures(out: string): Failure[] {
  const found = new Map<string, Failure>()
  for (const l of out.split("\n")) {
    const m = /^(\S.*?)(?:\(\d+,\d+\):|:\d+:\d+ -) error (TS\d+: .*)$/.exec(l.trim())
    if (!m) continue
    const f = { step: "typecheck", where: m[1] ?? "", title: m[2] ?? "" }
    found.set(describe(f), f)
  }
  return [...found.values()]
}

// ---- 作り直しの見分け ----

export type Rebuilds = { install: boolean; web: boolean; go: boolean; plugin: boolean }

// 変わったファイル（リポジトリからの相対）と、Go の実行ファイルに埋め込まれるファイルから、作り直す物を決める
export function rebuildsFor(paths: string[], embeds: ReadonlySet<string>): Rebuilds {
  const install = paths.some(p => p === "package.json" || p === "bun.lock")
  return {
    install,
    web:
      install ||
      paths.some(
        p =>
          (p.startsWith("web/") && !p.startsWith("web/dist/")) ||
          p === "scripts/web-build.ts" ||
          p === "scripts/fonts.ts" ||
          p === "scripts/emoji.ts" ||
          p.startsWith("third_party/noto-emoji/"),
      ),
    go: paths.some(p => p.endsWith(".go") || p === "go.mod" || p === "go.sum" || embeds.has(p)),
    plugin: paths.some(p => p.startsWith("clients/claude-code/")),
  }
}

// ./cmd/matomezu が埋め込むファイル（main の worktree の中の物だけ、相対）
function embedFiles(main: string): Set<string> {
  const out = execFileSync(
    "go",
    ["list", "-deps", "-f", '{{$d := .Dir}}{{range .EmbedFiles}}{{$d}}/{{.}}{{"\\n"}}{{end}}', "./cmd/matomezu"],
    { cwd: main, encoding: "utf8" },
  )
  return new Set(
    out
      .split("\n")
      .filter(p => p.startsWith(`${main}/`))
      .map(p => relative(main, p)),
  )
}

// ---- テストを流す ----

// stop が来たら、子とその下（playwright のワーカーや、それが立てた常駐）をまとめて止める
export async function run(
  cmd: string[],
  cwd: string,
  log: string,
  env: Record<string, string> = {},
  stop?: AbortSignal,
): Promise<number> {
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
      return await new Promise(res => child.on("close", code => res(code ?? 1)))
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
}

// go と e2e は同時に流れるので、足してもテストの枠（scripts/mem-cap.ts の SLICES.tests）に収まるようにする
// go は ./... を流した山の 1.5 倍ほど
export const GO_MEM_GB = 12
export const E2E_MEM_GB = 10

const pwJson = (logs: string, step: string) => join(logs, `${step}.json`)
// e2e の止まった所（scripts/e2e-stopped-at.ts が、落ちたテストの「ファイル:行」から止まった所の 1 行を引く形で書く）
const stoppedJson = (logs: string, step: string) => join(logs, `${step}.stopped-at.json`)
const readPwJson = (logs: string) => (existsSync(pwJson(logs, "e2e")) ? readFileSync(pwJson(logs, "e2e"), "utf8") : "")

// 軽い順。どれも通ったときだけ go と同時に E2E を流す
// lint と typecheck のコマンド。merge-request.ts の確かめも同じ物を流す
export const LINT = ["bun", "run", "lint", "--reporter=github"]
export const TYPECHECK = ["bun", "run", "typecheck"]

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
]

// ホストをまたぐテストを外す回に、Go のテストへ渡す環境変数（internal/server の crossesHosts(t) が読む）
export const SKIP_NET_ENV = "MATOMEZU_TEST_SKIP_NET"
// e2e の、ホストをまたぐテストの印（test の tag）
export const NET_TAG = "@net"

const goStep = (plan: Pick<Plan, "net">): Step => ({
  step: "go",
  cmd: ["go", "test", "-json", "./..."],
  memGB: GO_MEM_GB,
  failures: goFailures,
  env: (): Record<string, string> => (plan.net ? {} : { [SKIP_NET_ENV]: "1" }),
  rerun: fs => {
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
  },
})

export const e2eStep = (plan: Pick<Plan, "net">): Step => {
  // レポーター（list・止まった所・json）は playwright.config.ts が決める。json は PLAYWRIGHT_JSON_OUTPUT_FILE を置いたときに足す
  const cmd = ["bunx", "playwright", "test", ...(plan.net ? [] : ["--grep-invert", NET_TAG])]
  return {
    step: "e2e",
    cmd,
    memGB: E2E_MEM_GB,
    failures: (_out, logs) => playwrightFailures(readPwJson(logs)),
    complete: (_out, logs, failures) => playwrightComplete(readPwJson(logs), failures),
    rerun: fs => (fs.every(f => f.where !== "") ? [[...cmd, ...fs.map(f => f.where)]] : undefined),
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
}

// 落ちたテストは 1 回だけ流し直す。流し直して通っても落ちとし、rerun に流し直した結果を返す。
// stop で止められたら、流し直さずに落ちとして返す（呼んだ側が捨てる）
export async function runStep(s: Step, queue: string, logs: string, stop?: AbortSignal): Promise<StepResult> {
  const log = join(logs, `${s.step}.log`)
  const env = s.env?.(logs) ?? {}
  const result = (r: Omit<StepResult, "step">): StepResult => ({ step: s.step, ...r })
  const cmdOf = (cmd: string[]) => (s.memGB === undefined ? cmd : capped(cmd, s.memGB))
  if ((await run(cmdOf(s.cmd), queue, log, env, stop)) === 0)
    return result({ ok: true, failures: [], log, rerun: "none" })
  if (stop?.aborted) return result({ ok: false, failures: [], log, rerun: "none" })
  const out = readFileSync(log, "utf8")
  const cap = capResult(out)
  if (cap && cap.oomKill > 0)
    return result({
      ok: false,
      failures: [{ step: s.step, where: "", title: `メモリの上限（${cap.maxGB}GB）を超えたので止めた` }],
      log,
      rerun: "none",
    })
  const failures = s.failures(out, logs, queue)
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

// 軽い物は全部流して落ちた所をまとめて返す。go はいつも流し、軽い物がどれも通って plan が e2e を流すときは、go と同時に e2e を流す。
// go が落ちたら e2e を止めて、e2e の結果は返さない
// testAll が流す段（テストが作り物を渡す）
export type Steps = {
  install: string[]
  light: Step[]
  go: (plan: Plan) => Step
  e2e: (plan: Plan) => Step
}

export const STEPS: Steps = {
  install: ["bun", "install", "--frozen-lockfile"],
  light: LIGHT_STEPS,
  go: goStep,
  e2e: e2eStep,
}

export async function testAll(queue: string, logs: string, plan: Plan, steps: Steps = STEPS): Promise<StepResult[]> {
  keepEarlier(logs)
  mkdirSync(logs, { recursive: true })
  writeFileSync(join(logs, "plan.json"), JSON.stringify(plan))
  if ((await run(steps.install, queue, join(logs, "install.log"))) !== 0)
    return [
      {
        step: "install",
        ok: false,
        failures: [{ step: "install", where: "", title: "bun install" }],
        log: join(logs, "install.log"),
        rerun: "none",
      },
    ]
  const results: StepResult[] = []
  for (const s of steps.light) results.push(await runStep(s, queue, logs))
  const stopRecord = startLoadRecord(join(logs, LOAD_LOG), worktreesOf(queue))
  try {
    if (!(plan.e2e && results.every(r => r.ok))) return [...results, await runStep(steps.go(plan), queue, logs)]
    const stop = new AbortController()
    const e2e = runStep(steps.e2e(plan), queue, logs, stop.signal)
    const go = await runStep(steps.go(plan), queue, logs)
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

// ---- 取り込み ----

const portOf = (addr: string) => addr.slice(addr.lastIndexOf(":") + 1)

// main の開発の常駐（.dev-home）が待つポート（server.json の URL から。立っていなければ空で、入れ替えは常駐が無いと言う）
export function devPort(main: string): string {
  try {
    const { url } = JSON.parse(readFileSync(join(main, ".dev-home", "server.json"), "utf8")) as { url: string }
    return new URL(url).port
  } catch {
    return ""
  }
}

// 待ち受けている常駐の pid（無ければ undefined）
function listener(addr: string): number | undefined {
  const out = spawnSync("ss", ["-ltnpH", `sport = :${portOf(addr)}`], { encoding: "utf8" }).stdout ?? ""
  const m = /pid=(\d+)/.exec(out)
  return m ? Number(m[1]) : undefined
}

const alive = (pid: number) => existsSync(`/proc/${pid}`)

type Resident = { pid: number; argv: string[]; cwd: string; home: string }

function residentOf(pid: number): Resident | undefined {
  try {
    const argv = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean)
    const cwd = readlinkSync(`/proc/${pid}/cwd`)
    const env = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0")
    const home = env.find(e => e.startsWith("MATOMEZU_HOME="))?.slice("MATOMEZU_HOME=".length)
    return home ? { pid, argv, cwd, home: resolve(cwd, home) } : undefined
  } catch {
    return undefined
  }
}

async function waitFor(check: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(300)) if (check()) return true
  return check()
}

const sameArgs = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

// 常駐を同じ引数・作業フォルダ・MATOMEZU_HOME で入れ替え、したことの 1 行 said と、新しい本体を置けたか placed を返す。止めるのは pid で、起動は別のプロセス
async function replaceResident(main: string, addr: string): Promise<{ said: string; placed: boolean }> {
  let placed = false
  if (portOf(addr) === "") return { said: "常駐の入れ替えが要る（main の .dev-home に立っている常駐が無い）", placed }
  const pid = listener(addr)
  const old = pid === undefined ? undefined : residentOf(pid)
  if (!old) return { said: `常駐の入れ替えが要る（${addr} に MATOMEZU_HOME の分かる常駐が無い）`, placed }
  const bin = resolve(old.cwd, old.argv[0] ?? "")
  if ((await goBuild({ out: `${bin}.new`, cwd: main, stdio: "ignore" })) !== 0)
    throw new Error("常駐の go build に失敗した")
  const log = join(old.home, "server.log")
  for (let start = 0; start < MAX_STARTS; start++) {
    const current = listener(addr)
    if (current !== undefined) {
      process.kill(current, "SIGTERM")
      if (!(await waitFor(() => !alive(current) && listener(addr) === undefined, 30_000)))
        return { said: `常駐 ${current} が止まらない`, placed }
    }
    if (existsSync(`${bin}.new`)) {
      renameSync(`${bin}.new`, bin)
      placed = true
    }
    const from = existsSync(log) ? statSync(log).size : 0
    const fd = openSync(log, "a")
    spawn("setsid", ["nohup", ...old.argv], {
      cwd: old.cwd,
      env: { ...process.env, MATOMEZU_HOME: old.home },
      detached: true,
      stdio: ["ignore", fd, fd],
    }).unref()
    closeSync(fd)
    if (!(await waitFor(() => listener(addr) !== undefined, 30_000)))
      return { said: "常駐が起動しない（server.log を見る）", placed }
    const up = listener(addr)
    const now = up === undefined ? undefined : residentOf(up)
    // 止めた隙にほかのセッションが別の引数で起動した常駐なら、止めて立て直す
    if (!now || !sameArgs(now.argv, old.argv) || now.home !== old.home) continue
    const added = readFileSync(log, "utf8").slice(from)
    if (/is not added/.test(added))
      return { said: `常駐 ${now.pid} を起動した。server.log に「is not added」がある`, placed }
    return { said: `常駐を入れ替えた（pid ${now.pid}）`, placed }
  }
  return { said: `常駐を ${MAX_STARTS} 回立て直しても同じ引数で起動しなかった`, placed }
}

function pluginCache(main: string): string | undefined {
  const manifest = join(main, "clients/claude-code/.claude-plugin/plugin.json")
  const { name, version } = JSON.parse(readFileSync(manifest, "utf8")) as { name: string; version: string }
  const dir = join(homedir(), ".claude/plugins/cache", name, name, version)
  return existsSync(dir) ? dir : undefined
}

// main の worktree で、from..to の差分に要る物を作り直し、したことを 1 行ずつ返す
export async function rebuild(o: Options, from: string, to: string): Promise<string[]> {
  const paths = git(o.main, "diff", "--name-only", from, to).split("\n").filter(Boolean)
  const done: string[] = []
  // 1 つが投げても、ほかと結果のまとめは続ける
  const guard = async (name: string, f: () => Promise<boolean>) => {
    try {
      return await f()
    } catch (e) {
      done.push(`${name} に失敗（${e instanceof Error ? e.message.split("\n")[0] : String(e)}）`)
      return false
    }
  }
  let r: Rebuilds | undefined
  await guard("作り直す物の見分け", async () => {
    r = rebuildsFor(paths, embedFiles(o.main))
    return true
  })
  if (!r) return done
  const need = r
  const logs = join(o.logs, `rebuild-${short(to)}`)
  mkdirSync(logs, { recursive: true })
  // file はログのファイルの名前（name は出力に出す名前で、/ などを含む）
  const step = (name: string, file: string, cmd: string[]) =>
    guard(name, async () => {
      const log = join(logs, `${file}.log`)
      const ok = (await run(cmd, o.main, log)) === 0
      done.push(ok ? name : `${name} に失敗（${log}）`)
      return ok
    })
  if (need.install && !(await step("bun install", "install", ["bun", "install", "--frozen-lockfile"]))) return done
  if (need.web) await step("web/dist のビルド", "web", ["bun", "run", "build"])
  const built = need.go
    ? await guard("常駐の入れ替え", async () => {
        const { said, placed } = await replaceResident(o.main, o.addr)
        done.push(said)
        return placed
      })
    : true
  // 本体が変わってもプラグインの印（本体の印を含む）が変わるので、写しを入れ直す。本体を作り直せなければ、新しい引数を古い本体が読まないように入れ直さない
  if (need.plugin || need.go)
    await guard("プラグインの入れ直し", async () => {
      if (!built) {
        done.push("プラグインの入れ直しをしない（新しい本体を置けなかった）")
        return false
      }
      const cache = pluginCache(o.main)
      if (!cache) {
        done.push("プラグインの入れ直しが要る（キャッシュが無い）")
        return false
      }
      // 印を書いた写しを外で作ってから移す（使われているキャッシュに印の無い hooks.json が見える隙を作らない）
      const copy = mkdtempSync(join(tmpdir(), "matomezu-plugin-"))
      try {
        cpSync(join(o.main, "clients/claude-code"), copy, { recursive: true })
        // 本体の印が読めなければ印を書かない（比べる側は分からないとして何も知らせない）
        const build = devBuild(o.main)
        if (build) stampPlugin(copy, build)
        return await step("プラグインのキャッシュの入れ直し", "plugin", [
          "rsync",
          "-a",
          "--delete",
          `${copy}/`,
          `${cache}/`,
        ])
      } finally {
        rmSync(copy, { recursive: true, force: true })
      }
    })
  return done
}

// devBuild は、開発の本体（main の .dev-home の実行ファイル。無ければ PATH の matomezu）の中身の印（読めなければ空。プラグインの印に入れる）
function devBuild(main: string): string {
  try {
    const dev = join(main, ".dev-home", "matomezu")
    const found = existsSync(dev) ? dev : execFileSync("sh", ["-c", "command -v matomezu"], { encoding: "utf8" }).trim()
    return createHash("sha256")
      .update(readFileSync(realpathSync(found)))
      .digest("hex")
      .slice(0, 16)
  } catch {
    return ""
  }
}

export function ensureQueue(main: string, queue: string): void {
  if (existsSync(join(queue, ".git"))) return
  git(main, "worktree", "add", "--detach", queue, "HEAD")
}

export const describe = (f: Failure) => `${f.step}: ${[f.where, f.title].filter(Boolean).join(" ")}`

export type Pushed = { ok: true } | { ok: false; why: string }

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
