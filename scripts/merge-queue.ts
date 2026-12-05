// 平行作業のブランチを main へ取り込むキュー。取り込み専用の worktree でブランチに main を取り込み、全部のテストを 1 か所で流し、
// 通れば main を fast-forward して、差分に応じて開発の常駐を作り直す
//   bun scripts/merge-queue.ts [--main <dir>] [--queue <dir>] [--port <ポート>] [--no-rebuild] [--push] [--result <file>] <ブランチ>[:<sha>]...
//   <ブランチ>:<sha>: ブランチの名前でその sha を入れる（sha が無ければ、ロックを取った時のブランチの先）
//   --main: main を checkout している worktree（既定はこのスクリプトのあるリポジトリ）
//   --queue: 取り込み専用の worktree（既定は main の worktree の隣の matomezu-merge-queue。無ければ作る）
//   --port: 作り直す開発の常駐の待ち受け（既定は、main の .dev-home の常駐が server.json に書いたポート）
//   --push: main が進んだら origin へ push する
//   --result: 結果（Report）を json で書くファイル
// 進め方
//   1. リポジトリに 1 つのロック（flock）を取る。ff と作り直しが終わるまで持つ
//   2. ブランチを SHA に直し、main の上に順に重ねる。マージのコミットのはじめの親はブランチ（main にはマージのコミットを作らない）。
//      衝突したブランチは外して残りで続ける。サブのブランチの ref は動かさない。
//      --result と --push で頼まれた回（merge-request.ts）は、ロックを取った時に並んでいるほかの頼みも、自分の後ろに並んだ順に重ね、
//      結果をそれぞれの --result に書く。一緒に流された頼みの回は、ロックを取ると結果が書いてあるので、それを出して終わる
//      ソースから作る engine.js は、重ねるたびに作り直し、ソースと食い違えば作り直した物を重ねる（衝突したのがそれだけなら解く）
//   3. lint → typecheck → bun test を流し、どれも通れば go test と e2e を同時に流す（go が落ちたら e2e は止める）。落ちたテストがあれば外す。
//      e2e は、差分が e2e の読まない物だけなら流さない。ホストをまたぐテスト（Go の crossesHosts(t)・e2e の @net）は、
//      それに関わるファイルが変わった回だけ流す。前に全部を流して通ってから 5 時間がたったあとの回は、全部を流す（stepsFor・planFor）。
//      全部を流す回で、ふだんは外すテストだけが落ちたら入れ、まだ知らせていない落ちを要約に出して、頼んだ側に main_manager へ知らせさせる
//      落ちたテストは 1 回だけ流し直し、その結果（通れば揺れの疑い）を添えて返す。原因を調べて直すのは、頼んだブランチの側。
//      はじめの回の e2e の跡（e2e/.results の error-context などと json の報告）は、ログの置き場の e2e.results と e2e.first.json に残す
//   4. 通れば main を fast-forward する。main がその間に進んでいたら、重ねる所からやり直す
//   5. 2 件以上を重ねて落ちたら、1 件ずつ順に 2〜4 を流す（通った物は入る）
//   6. --push なら、main が進んだときに origin へ push する。失敗したら要約に出し、0 以外で終わる
//   7. 入った差分で、bun install・web/dist のビルド・Go の常駐の入れ替え・Claude Code のプラグインのキャッシュの入れ直しを決めて行う
// 終わりに、入った物・外した物・重ねたときだけ落ちた物・push・作り直した物を数行で出し、ブランチごとに 1 行を HISTORY に足す。全部が入り push もできれば 0 で終わる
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

export type Candidate = { name: string; sha: string }
// why は作り直せなかったときのログ
export type Conflict = Candidate & { files: string[]; why?: string }
// onTip は tip に重ねた物（main に入るのは、テストが通って ff できたとき）。regenerated はそのうち GENERATED を作り直して重ねた物
export type Stacked = {
  tip: string
  onTip: Candidate[]
  already: Candidate[]
  conflicts: Conflict[]
  regenerated: Candidate[]
}

// ソースから作る物。ブランチが作り直し忘れたときと、両側が変えたとき（マージした中身はどちらのソースから作った物とも違う）、重ねた物がソースと食い違うので作り直す
export const GENERATED = { path: "internal/engine/engine.js", script: "build:engine" }

// 取り込み専用の worktree で GENERATED を作り直す。log はその出力
export type Regenerate = (queue: string) => { ok: boolean; log: string }

const MAX_ROUNDS = 3
const MAX_STARTS = 3

export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

// リポジトリの共通の git の置き場（どの worktree から見ても同じ）
export const commonDir = (dir: string) => resolve(dir, git(dir, "rev-parse", "--git-common-dir"))
// キューのログ・HISTORY・merge-request.ts の印の置き場
export const queueDir = (common: string) => join(common, "merge-queue")
// merge-request.ts が並んでいる印（requestsDir の下の <pid>.json）。pid は merge-request.ts のプロセス、
// queuePid はそれが起こしたキュー（merge-queue.ts）のプロセス。起こす前の印には無い
export type Request = { branch: string; sha: string; worktree: string; pid: number; at: string; queuePid?: number }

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
// 頼み r の起こしたキューが流れているか。pid が使い回されたほかのプロセス（ほかの頼みのキューも）と取り違えないよう、
// コマンドの行にその頼みの結果のファイルがあるかで見る
export const queueRunning = (common: string, r: Request) =>
  r.queuePid !== undefined && commandOf(r.queuePid).includes(resultOf(common, r.pid))
// merge-request.ts が止められても、起こしたキューが流れている間は並んでいると見る。
// pid が使い回されたほかのプロセスを、並んでいると見ない
const requesting = (common: string, r: Request) =>
  commandOf(r.pid).includes("merge-request.ts") || queueRunning(common, r)

// 並んでいる印のファイル（<pid>.json）。同じ置き場の結果とログは印でない
const MARK = /^\d+\.json$/

// 並んでいる頼み。プロセスの無い印は消す
export function queuedRequests(common: string, isAlive = (r: Request) => requesting(common, r)): Request[] {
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
      for (const leftover of [path, path.replace(/\.json$/, ".result"), path.replace(/\.json$/, ".log")])
        rmSync(leftover, { force: true })
      return []
    })
}

// 頼みの結果のファイル（merge-request.ts が --result で渡す）
export const resultOf = (common: string, pid: number) => join(requestsDir(common), `${pid}.result`)

export type Gathered = { candidate: Candidate; result: string }

// ロックを取った時に並んでいるほかの頼み（own はこの回の結果のファイル）。一緒に重ねて流し、結果はそれぞれのファイルに書く。
// 自分の後ろに、並んだ順に重ねる。結果が書いてある頼みは、前の回が一緒に流した物。この回の候補と同じブランチの頼みは重ねない
export function gather(common: string, own: string, mine: Candidate[], queued = queuedRequests(common)): Gathered[] {
  const names = new Set(mine.map(c => c.name))
  const out: Gathered[] = []
  for (const r of [...queued].sort((x, y) => x.at.localeCompare(y.at))) {
    const result = resultOf(common, r.pid)
    if (resolve(result) === resolve(own) || existsSync(result) || names.has(r.branch)) continue
    names.add(r.branch)
    out.push({ candidate: { name: r.branch, sha: r.sha }, result })
  }
  return out
}

// 1 つの頼みに返す結果。行き先と作り直して重ねた物はその頼みのブランチの物だけ（push・作り直し・揺れは回の物）。
// 行き先の付かなかったブランチ（回が途中で止まった）は main-side にする
export function reportFor(r: Report, mine: Candidate[]): Report {
  const same = (a: Candidate) => (b: Candidate) => a.name === b.name && a.sha === b.sha
  const outcomes = mine.flatMap((c): Outcome[] => {
    const got = r.outcomes.filter(same(c))
    return got.length > 0 ? got : [{ ...c, kind: "main-side", why: "回が途中で止まり、行き先が付かなかった" }]
  })
  return { ...r, outcomes, regenerated: r.regenerated.filter(g => mine.some(same(g))) }
}

// キューを 1 本ずつにするロック。restart-subs.ts も取る
export const queueLock = (common: string) => join(common, "merge-queue.lock")

function gitOk(dir: string, ...args: string[]): boolean {
  return spawnSync("git", args, { cwd: dir, stdio: "ignore" }).status === 0
}

const short = (sha: string) => sha.slice(0, 8)

// base の上に候補を順に重ねる。queue は取り込み専用の worktree（中の変更は捨てる）。
// 重ねるたびに GENERATED を作り直し、ソースと食い違えば作り直した物を重ねる
export function stack(queue: string, base: string, candidates: Candidate[], regenerate: Regenerate): Stacked {
  let tip = base
  const onTip: Candidate[] = []
  const already: Candidate[] = []
  const conflicts: Conflict[] = []
  const regenerated: Candidate[] = []
  for (const c of candidates) {
    if (gitOk(queue, "merge-base", "--is-ancestor", c.sha, tip)) {
      already.push(c)
      continue
    }
    const forward = gitOk(queue, "merge-base", "--is-ancestor", tip, c.sha)
    git(queue, "checkout", "-q", "-f", "--detach", c.sha)
    const message = forward
      ? `Regenerate ${GENERATED.path} on ${c.name}`
      : `Merge ${tip === base ? "main" : "the queue"} (${short(tip)}) into ${c.name}`
    const clean = forward || gitOk(queue, "merge", "--no-ff", "--no-edit", "-m", message, tip)
    const files = clean ? [] : git(queue, "diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean)
    if (!clean && !(files.length === 1 && files[0] === GENERATED.path)) {
      git(queue, "merge", "--abort")
      conflicts.push({ ...c, files })
      continue
    }
    const r = regenerate(queue)
    if (!r.ok && !clean) {
      git(queue, "reset", "-q", "--hard")
      conflicts.push({ ...c, files: [GENERATED.path], why: r.log })
      continue
    }
    // 衝突が無く作り直せなければ、重ねた物のまま進む（ソースとの食い違いはテストが見る）
    if (!r.ok) git(queue, "reset", "-q", "--hard")
    else {
      const differs = git(queue, "status", "--porcelain", "--", GENERATED.path) !== ""
      if (differs) git(queue, "add", GENERATED.path)
      // 衝突したマージを --no-edit で閉じると「# Conflicts:」が残るので、いつものメッセージを渡す
      if (!clean || (differs && forward)) git(queue, "commit", "-q", "-m", message)
      else if (differs) git(queue, "commit", "-q", "--amend", "-m", message)
      if (!clean || differs) regenerated.push(c)
    }
    tip = git(queue, "rev-parse", "HEAD")
    onTip.push(c)
  }
  git(queue, "checkout", "-q", "-f", "--detach", tip)
  return { tip, onTip, already, conflicts, regenerated }
}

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
export const unreadByTestsBetween = (dir: string, from: string, to: string) =>
  unreadByTests(git(dir, "diff", "--name-status", from, to))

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

// main を進める所（ff と push）を 1 本ずつにするロック。キューの全体のロック（queueLock）とは別で、
// キューがテストを流す間も、テストを流さずに入れる merge-request.ts が main を進められる
export const mainLock = (common: string) => join(common, "merge-queue-main.lock")

// mainLock を持って fn を流す。flock の子がこちらの標準入力が閉じるまで持つので、このプロセスが落ちてもロックは外れる
export async function withMainLock<T>(common: string, fn: () => T | Promise<T>): Promise<T> {
  const holder = spawn("flock", [mainLock(common), "-c", "echo; cat"], { stdio: ["pipe", "pipe", "ignore"] })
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
export function errorLines(step: string, out: string, max = 5): Failure[] {
  return out
    .split("\n")
    .filter(l => /error/i.test(l))
    .slice(0, max)
    .map(l => ({ step, where: "", title: l.trim() }))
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
async function run(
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
  failures: (out: string, logs: string) => Failure[]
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
export const GO_MEM_GB = 8
export const E2E_MEM_GB = 10

const pwJson = (logs: string, step: string) => join(logs, `${step}.json`)
// e2e の止まった所（scripts/e2e-stopped-at.ts が、落ちたテストの「ファイル:行」から止まった所の 1 行を引く形で書く）
const stoppedJson = (logs: string, step: string) => join(logs, `${step}.stopped-at.json`)
const readPwJson = (logs: string) => (existsSync(pwJson(logs, "e2e")) ? readFileSync(pwJson(logs, "e2e"), "utf8") : "")

// 軽い順。どれも通ったときだけ go と同時に E2E を流す
const LIGHT_STEPS: Step[] = [
  { step: "lint", cmd: ["bun", "run", "lint"], failures: out => errorLines("lint", out) },
  { step: "typecheck", cmd: ["bun", "run", "typecheck"], failures: out => errorLines("typecheck", out) },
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
  const failures = s.failures(out, logs)
  const whole = failures.length > 0 && (s.complete?.(out, logs, failures) ?? true)
  const reruns = whole ? s.rerun?.(failures) : undefined
  s.keep?.(queue, logs)
  if (!reruns) return result({ ok: false, failures, log, rerun: "none" })
  for (const [i, cmd] of reruns.entries()) {
    const again = join(logs, `${s.step}.rerun${i}.log`)
    if ((await run(cmdOf(cmd), queue, again, env)) !== 0) {
      const still = s.failures(readFileSync(again, "utf8"), logs)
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

const STEPS: Steps = {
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

export type Attempt =
  | { kind: "merged"; stacked: Stacked; plan?: Plan; fullOnly?: Failure[] }
  | { kind: "failed"; stacked: Stacked; base: string; logs: string; results: StepResult[]; plan?: Plan }
  | { kind: "nothing"; stacked: Stacked }
  | { kind: "stopped"; reason: string; stacked?: Stacked }

// 重ねてテストを流し、通れば main を ff する。ff の前に main が進んでいたら重ね直す。
// 重ね直した物とテストの済んだ物の差が、テストの結果を変えない物だけなら（候補が抜けても、その差がそうなら）、流し直さない
export async function attempt(
  o: Pick<Options, "main" | "queue" | "logs">,
  candidates: Candidate[],
  test: (queue: string, logs: string, plan: Plan) => Promise<StepResult[]> = testAll,
  now: () => Date = () => new Date(),
): Promise<Attempt> {
  const common = commonDir(o.main)
  let stacked: Stacked | undefined
  let tested: Stacked | undefined
  let plan: Plan | undefined
  // 全部を流す回で、ふだんは外すテストだけが落ちた物（入れて知らせる）
  let fullOnly: Failure[] | undefined
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const base = git(o.main, "rev-parse", "refs/heads/main")
    stacked = stack(o.queue, base, candidates, regenerateWith(join(o.logs, "regenerate")))
    if (stacked.onTip.length === 0) return { kind: "nothing", stacked }
    if (!(tested && unreadByTestsBetween(o.queue, tested.tip, stacked.tip))) {
      const logs = join(o.logs, short(stacked.tip))
      const started = now()
      plan = planFor(o.queue, o.logs, base, stacked.tip, started)
      const results = await test(o.queue, logs, plan)
      fullOnly = undefined
      if (!results.every(r => r.ok)) {
        // 全部を流した回でも、落ちが残っている間は済んだことにしない（次の回も全部を流す）
        fullOnly = plan.normal ? beyondNormal(results, plan.normal, netTestsOf(o.queue)) : undefined
        if (!fullOnly) return { kind: "failed", stacked, base, logs, results, plan }
      } else if (plan.full) writeFileSync(join(o.logs, FULL_RUN), started.toISOString())
      tested = stacked
    }
    const tip = stacked.tip
    const ff = await withMainLock(common, () => fastForward(o.main, base, tip))
    if (ff === "dirty")
      return { kind: "stopped", reason: "main の worktree の追跡するファイルに未コミットがある", stacked }
    if (ff === "failed") return { kind: "stopped", reason: "main を fast-forward できなかった", stacked }
    if (ff === "done") return { kind: "merged", stacked, plan, ...(fullOnly ? { fullOnly } : {}) }
  }
  return { kind: "stopped", reason: `main が進み続け ${MAX_ROUNDS} 回 ff できなかった`, stacked }
}

// ---- 作り直し ----

const portOf = (addr: string) => addr.slice(addr.lastIndexOf(":") + 1)

// main の開発の常駐（.dev-home）が待つポート（server.json の URL から。立っていなければ空で、入れ替えは常駐が無いと言う）
function devPort(main: string): string {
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
async function rebuild(o: Options, from: string, to: string): Promise<string[]> {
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

function ensureQueue(main: string, queue: string): void {
  if (existsSync(join(queue, ".git"))) return
  git(main, "worktree", "add", "--detach", queue, "HEAD")
}

const describe = (f: Failure) => `${f.step}: ${[f.where, f.title].filter(Boolean).join(" ")}`

const RERUN_NOTE = { none: "", passed: "（流し直しで通った。揺れの疑い）", failed: "（流し直しても落ちた）" }

// 落ちたステップの理由。読み取れた落ちが無ければログのパス
const whyOf = (results: StepResult[]) =>
  results
    .filter(r => !r.ok)
    .flatMap(r =>
      r.failures.length > 0
        ? r.failures.map(f => describe(f) + RERUN_NOTE[r.rerun] + (f.note ?? ""))
        : [`${r.step}: ${r.log}`],
    )

// ブランチごとの行き先。failed の base は重ねた main、logs はそのテストのログの置き場。
// main-side は main の側の都合（main の worktree の未コミットなど）で入れられなかった物。
export type Outcome = Candidate &
  (
    | { kind: "merged" | "already" }
    | { kind: "conflict"; files: string[]; why?: string }
    | { kind: "failed"; base: string; logs: string; why: string[] }
    | { kind: "main-side"; why: string }
  )

export type Pushed = { ok: true } | { ok: false; why: string }

// キューの 1 回の結果。--result のファイルにこの形で書く
export type Report = {
  outcomes: Outcome[]
  // テストを流した回ごとの、流した物（重ねて落ち 1 件ずつ流したときは、いくつも）
  ran?: Plan[]
  // 全部を流す回で、ふだんは外すテストだけが落ちた物（ブランチは入れた）
  fullOnly?: Failure[]
  // そのうち、まだ main_manager に知らせていない物（頼んだ AI が知らせる。同じ落ちは 1 回だけ）
  notify?: Failure[]
  regenerated: Candidate[]
  flaky: Failure[]
  pushed?: Pushed
  rebuilt: string[]
}

// 流した物を一言で
export function describePlan(p: Plan): string {
  if (p.full) return "全部（前に全部を流して通ってから 5 時間がたった回）"
  const left = [...(p.e2e ? [] : ["e2e"]), ...(p.net ? [] : ["ホストをまたぐテスト"])]
  return left.length === 0 ? "全部" : `${left.join("と")}を外した`
}

const uniquePlans = (ps: Plan[]) => [...new Map(ps.map(p => [JSON.stringify(p), p])).values()]

// 結果を数行に
export function summary(r: Report): string[] {
  const lines: string[] = []
  const merged = r.outcomes.filter(o => o.kind === "merged")
  if (merged.length > 0) lines.push(`入った: ${merged.map(c => `${c.name} ${short(c.sha)}`).join("、")}`)
  for (const o of r.outcomes) if (o.kind === "already") lines.push(`入っていた: ${o.name} ${short(o.sha)}`)
  for (const c of r.regenerated) lines.push(`作り直して重ねた: ${c.name}（${GENERATED.path}）`)
  for (const o of r.outcomes) {
    if (o.kind === "conflict")
      lines.push(`衝突: ${o.name}（${o.files.join("、")}）`, ...(o.why ? [`  作り直せなかった: ${o.why}`] : []))
    if (o.kind === "failed")
      lines.push(
        `落ちた: ${o.name}（main ${short(o.base)} に重ねた。ログ ${o.logs}）`,
        ...o.why.slice(0, 8).map(w => `  ${w}`),
      )
    if (o.kind === "main-side") lines.push(`main の側で止めた: ${o.name}（${o.why}）`)
  }
  for (const p of uniquePlans(r.ran ?? [])) lines.push(`流した物: ${describePlan(p)}`)
  if ((r.fullOnly ?? []).length > 0)
    lines.push(
      `全部を流した回で、ふだんは外すテストだけが落ちた（入れた）: ${(r.fullOnly ?? []).map(describe).join("、")}`,
    )
  if ((r.notify ?? []).length > 0)
    lines.push(
      `次: main_manager に send_message で知らせる（全部を流した回で、ふだんは外すテストが落ちた: ${(r.notify ?? []).map(describe).join("、")}）`,
    )
  if (r.flaky.length > 0) lines.push(`揺れた: ${r.flaky.map(describe).join("、")}`)
  if (r.pushed) lines.push(r.pushed.ok ? "push 済み" : `push に失敗（${r.pushed.why}）`)
  if (r.rebuilt.length > 0) lines.push(`作り直し: ${r.rebuilt.join("、")}`)
  return lines
}

// 履歴に書く行き先。direct はキューに並ばず、テストを流さずに入った物（merge-request.ts が書く）
export type HistoryEntry = Outcome | (Candidate & { kind: "direct" })

// 履歴の 1 行（タブで区切る）: 時刻・ブランチ・sha・行き先・理由のはじめ
export function historyLine(o: HistoryEntry, at: Date): string {
  const why =
    o.kind === "conflict"
      ? o.files.join(" ")
      : o.kind === "failed"
        ? `${o.why[0] ?? ""} ログ ${o.logs}`
        : o.kind === "main-side"
          ? o.why
          : ""
  return [at.toISOString(), o.name, short(o.sha), o.kind, why].join("\t")
}

export const HISTORY = "history.tsv"
// 全部を流す回の落ちで、main_manager に知らせた物（describe の文の並び。キューのログの置き場の中）
export const FULL_RUN_NOTIFIED = "full-run-notified.json"

// まだ知らせていない落ちを返し、知らせた物に足す
export function notifyOnce(logs: string, failures: Failure[]): Failure[] {
  const file = join(logs, FULL_RUN_NOTIFIED)
  const told = new Set<string>(existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as string[]) : [])
  const fresh = failures.filter(f => !told.has(describe(f)))
  if (fresh.length > 0) writeFileSync(file, JSON.stringify([...told, ...fresh.map(describe)]))
  return fresh
}

// はじめの試みと、重ねて落ちたときの 1 件ずつの試み（one）から、ブランチごとの行き先を決める。
// 1 件ずつの途中で main の側の都合で止まったら、残りも main-side にする
export async function collect(
  first: Attempt,
  one: (c: Candidate) => Promise<Attempt>,
): Promise<Pick<Report, "outcomes" | "regenerated" | "flaky" | "ran" | "fullOnly">> {
  const outcomes: Outcome[] = []
  const ran: Plan[] = []
  const fullOnly: Failure[] = []
  const tested = (a: Attempt) => {
    if ((a.kind === "merged" || a.kind === "failed") && a.plan) ran.push(a.plan)
    if (a.kind === "merged") fullOnly.push(...(a.fullOnly ?? []))
  }
  const regenerated: Candidate[] = []
  const flaky: Failure[] = []
  const stackedOutcomes = (s: Stacked) =>
    outcomes.push(
      ...s.already.map(c => ({ ...c, kind: "already" as const })),
      ...s.conflicts.map(c => ({ ...c, kind: "conflict" as const })),
    )
  const failedOutcome = (c: Candidate, a: Attempt & { kind: "failed" }): Outcome => ({
    ...c,
    kind: "failed",
    base: a.base,
    logs: a.logs,
    why: whyOf(a.results),
  })
  const stopped = (cs: Candidate[], why: string) =>
    outcomes.push(...cs.map(c => ({ ...c, kind: "main-side" as const, why })))
  const take = (a: Attempt): boolean => {
    if (a.stacked) stackedOutcomes(a.stacked)
    if (a.kind === "merged") {
      outcomes.push(...a.stacked.onTip.map(c => ({ ...c, kind: "merged" as const })))
      regenerated.push(...a.stacked.regenerated)
    }
    if (a.kind === "stopped") stopped(a.stacked?.onTip ?? [], a.reason)
    return a.kind !== "stopped"
  }

  if (first.kind === "failed" && first.stacked.onTip.length > 1) {
    // 重ねて落ちたら 1 件ずつ。衝突したブランチは外してある
    let anyFailed = false
    const rest = [...first.stacked.onTip]
    for (let c = rest.shift(); c; c = rest.shift()) {
      const a = await one(c)
      tested(a)
      if (a.kind === "failed") {
        anyFailed = true
        outcomes.push(failedOutcome(c, a))
      } else if (!take(a)) {
        stopped(rest, a.kind === "stopped" ? a.reason : "")
        break
      }
    }
    if (!anyFailed)
      flaky.push({ step: "まとめ", where: "", title: "重ねると落ち、1 件ずつでは通った（揺れか組み合わせ）" })
    stackedOutcomes(first.stacked)
  } else if (first.kind === "failed") {
    stackedOutcomes(first.stacked)
    outcomes.push(...first.stacked.onTip.map(c => failedOutcome(c, first)))
  } else take(first)
  tested(first)
  return { outcomes, regenerated, flaky, ran, fullOnly }
}

// 入ったか入っていた物だけなら、うまくいった
export const succeeded = (r: Report) =>
  r.outcomes.every(x => x.kind === "merged" || x.kind === "already") && r.pushed?.ok !== false

// ---- 入口 ----

export type Options = {
  main: string
  queue: string
  addr: string
  logs: string
  rebuild: boolean
  push: boolean
  result?: string
}

export const USAGE =
  "bun scripts/merge-queue.ts [--main <dir>] [--queue <dir>] [--port <ポート>] [--no-rebuild] [--push] [--result <file>] <ブランチ>[:<sha>]..."

function parseArgs(argv: string[]): { options: Omit<Options, "logs">; branches: string[] } {
  const scriptRepo = dirname(import.meta.dir)
  let main = scriptRepo
  let queue: string | undefined
  let port: string | undefined
  let rebuild = true
  let push = false
  let result: string | undefined
  const branches: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--main") main = resolve(argv[++i] ?? "")
    else if (a === "--queue") queue = resolve(argv[++i] ?? "")
    else if (a === "--port") port = argv[++i]
    else if (a === "--no-rebuild") rebuild = false
    else if (a === "--push") push = true
    else if (a === "--result") result = resolve(argv[++i] ?? "")
    else if (a !== undefined) branches.push(a)
  }
  return {
    options: {
      main,
      queue: queue ?? join(dirname(main), "matomezu-merge-queue"),
      addr: `127.0.0.1:${port ?? devPort(main)}`,
      rebuild,
      push,
      result,
    },
    branches,
  }
}

// <ブランチ>:<sha> なら、その sha を入れる（ref に : は使えない）。sha が無ければ、ロックを取った時のブランチの先
export function candidateOf(dir: string, arg: string): Candidate {
  const at = arg.indexOf(":")
  const name = at < 0 ? arg : arg.slice(0, at)
  return { name, sha: git(dir, "rev-parse", "--verify", `${at < 0 ? name : arg.slice(at + 1)}^{commit}`) }
}

async function main(argv: string[]): Promise<number> {
  const { options, branches } = parseArgs(argv)
  if (branches.length === 0) {
    console.error(USAGE)
    return 2
  }
  if (
    spawnSync("git", ["symbolic-ref", "-q", "HEAD"], { cwd: options.main, encoding: "utf8" }).stdout.trim() !==
    "refs/heads/main"
  ) {
    console.error(`${options.main} は main を checkout していない（--main で main の worktree を渡す）`)
    return 2
  }
  const common = commonDir(options.main)
  const o: Options = { ...options, logs: queueDir(common) }
  if (o.result && existsSync(o.result)) {
    const report = JSON.parse(readFileSync(o.result, "utf8")) as Report
    console.log("前の回が一緒に流した")
    for (const line of summary(report)) console.log(line)
    return succeeded(report) ? 0 : 1
  }
  const mine = branches.map(b => candidateOf(o.main, b))
  const others = o.result && o.push ? gather(common, o.result, mine) : []
  if (others.length > 0)
    console.log(`一緒に流す: ${others.map(g => `${g.candidate.name} ${short(g.candidate.sha)}`).join("、")}`)
  const candidates = [...mine, ...others.map(g => g.candidate)]
  ensureQueue(o.main, o.queue)
  const start = git(o.main, "rev-parse", "refs/heads/main")

  const { outcomes, regenerated, flaky, ran, fullOnly } = await collect(await attempt(o, candidates), c =>
    attempt(o, [c]),
  )

  const end = git(o.main, "rev-parse", "refs/heads/main")
  // main を進めたのがこのキューのときだけ（テストを流さずに入った物だけで進んだなら、入れた側が push した）。
  // 作り直しはこの機械の中の事なので、先に push して main を外へ出す
  const entered = outcomes.some(x => x.kind === "merged") && end !== start
  const pushed = o.push && entered ? await withMainLock(commonDir(o.main), () => pushMain(o.main)) : undefined
  const rebuilt = o.rebuild && entered ? await rebuild(o, start, end) : []
  mkdirSync(o.logs, { recursive: true })
  const notify = notifyOnce(o.logs, fullOnly ?? [])
  const report: Report = { outcomes, regenerated, flaky, ran, fullOnly, notify, pushed, rebuilt }
  const at = new Date()
  for (const out of outcomes) appendFileSync(join(o.logs, HISTORY), `${historyLine(out, at)}\n`)
  if (notify.length > 0)
    appendFileSync(
      join(o.logs, HISTORY),
      `${[at.toISOString(), "-", "-", "full-only", notify.map(describe).join("、")].join("\t")}\n`,
    )
  // 知らせるのは頼んだ自分だけ（一緒に流した頼みには知らせを渡さない）
  for (const g of others) writeFileSync(g.result, JSON.stringify({ ...reportFor(report, [g.candidate]), notify: [] }))
  const own = others.length > 0 ? reportFor(report, mine) : report
  if (o.result) writeFileSync(o.result, JSON.stringify(own))
  for (const line of summary(own)) console.log(line)
  return succeeded(own) ? 0 : 1
}

// ロックの中で動かし直す（スクリプトが落ちても flock が外す）
if (import.meta.main) {
  if (process.env.MERGE_QUEUE_LOCKED === "1") process.exit(await main(process.argv.slice(2)))
  const { options } = parseArgs(process.argv.slice(2))
  const lock = queueLock(commonDir(options.main))
  const r = spawnSync("flock", [lock, process.execPath, import.meta.path, ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, MERGE_QUEUE_LOCKED: "1" },
  })
  process.exit(r.status ?? 1)
}
