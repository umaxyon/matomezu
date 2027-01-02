// AI の新しい版の見回り（.github/workflows/ai-updates.yml）の結果を GitHub から読み、連携が壊れたかもしれない事を main_manager への知らせにする。見張り（scripts/merge-results.ts）だけが使う。
// Windows と Mac の通し（ai-runs.yml）の結果も読む。
// 知らせるのは、名前が消えた・確かめた版だけで働く所に新しい版が出た・取れないのが続く・見回りそのものが止まった・通しが不合格・新しい版の通しの結果が出ない、のとき。同じ事は 1 回だけ。
// 最後に読んだ結果は <共通 dir>/merge-queue/ai-updates.json に残る
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { STEPS, type Step } from "../eval/environments/tool/steps"
import type { Found, Report } from "../eval/environments/updates/check"
import { readChecked, tableOf } from "../eval/environments/updates/page"
import { cleanRuns, localRuns, mergeRuns, ON_GITHUB, RUNS, type Runs } from "../eval/environments/updates/runs"
import { queueDir } from "./merge-queue"
import { MANAGER, type Message, resultsDir, TESTER, writeAtomic, writeResult } from "./request-store"

// 書庫のブック「AI の新しい版の見回り」のページ。テスターが書き直す
const PAGE = "9e421369"
const WORKFLOW = "ai-updates.yml"
const ARTIFACT = "ai-updates"
const RUNS_WORKFLOW = "ai-runs.yml"
const RUNS_ARTIFACT = "ai-runs"
const READ_EVERY_MS = 60 * 60_000
// 見張りの印（scripts/merge-results.ts の WATCH_STALE_MS）が古くならない間に諦める
const GH_LIMIT_MS = 30_000
const DAY_MS = 24 * 60 * 60_000
// 配布元の一時の不調は知らせない
const UNREADABLE_MS = 2 * DAY_MS
// 見回りは毎日流れる
const STOPPED_MS = 3 * DAY_MS
// 新しい版が出てから、通しの結果を待つ長さ
const NO_RUN_MS = 3 * DAY_MS

export interface WatchState {
  tried: string // 最後に GitHub を読みに行った時刻
  since: string // 見張り始めた時刻。結果がまだ無い間、見回りが止まったかをここから数える
  run?: number // 最後に読んだ回
  report?: Report
  runsRun?: number // 最後に読んだ、通しの回
  runs?: Runs // GitHub での通しの、環境ごとの最後の結果
  runsSince?: string // 通しの結果を待ち始めた時刻
  told: string[] // 知らせた事の印
  shown?: string // 最後に書き直しを頼んだ表の印
}

const nameOf = (f: Found) =>
  `${f.ai}（${f.ui === "terminal" ? "端末版" : "デスクトップ版"}、${{ linux: "Linux", windows: "Windows", mac: "Mac" }[f.os]}${f.ahead ? "、先行版" : ""}）${f.version ?? ""}`

type Problem = { key: string; line: string }

function problemsOf(f: Found, now: number): Problem[] {
  const out: Problem[] = []
  if (f.state === "missing") {
    const names = (f.missing ?? []).join(", ")
    out.push({ key: `${f.id}|${f.version}|missing|${names}`, line: `${nameOf(f)}: 名前が見つからない: ${names}` })
  }
  if (f.known) {
    out.push({
      key: `${f.id}|${f.version}|known`,
      line: `${nameOf(f)}: matomezu が確かめた版（${f.known}）だけで働く所がある。新しい版で確かめて、コードの版を直す`,
    })
  }
  if (f.state === "unreadable" && now - Date.parse(f.since) >= UNREADABLE_MS)
    out.push({
      key: `${f.id}|unreadable|${f.since}`,
      line: `${nameOf(f)}: ${f.since} から確かめられない: ${f.why ?? ""}`,
    })
  return out
}

// GitHub で流す環境 f の、通しの不合格と、出ない結果
const named = (steps: Step[]) => steps.map(s => `「${STEPS[s].replace(/^\d /, "")}」`).join("")

function runProblems(f: Found, state: WatchState, now: number): Problem[] {
  if (!ON_GITHUB.some(t => t.id === f.id)) return []
  const run = state.runs?.[f.id]
  if (run && run.failed.length > 0) {
    return [
      {
        key: `${f.id}|${run.version}|run|${run.failed.join(",")}`,
        line: `${nameOf({ ...f, version: run.version })}: 通しで${named(run.failed)}が不合格（matomezu ${run.commit}。GitHub Actions の ${RUNS_WORKFLOW}）`,
      },
    ]
  }
  if (run?.works?.length)
    return [
      {
        key: `${f.id}|works|${run.works.join(",")}`,
        line: `${nameOf({ ...f, version: run.version })}: 未対応と見ていた${named(run.works)}が、通しで通った。programs の limits から外せるかを見る`,
      },
    ]
  const from = Math.max(Date.parse(f.since), Date.parse(state.runsSince ?? new Date(now).toISOString()))
  if (f.version === undefined || run?.version === f.version || now - from < NO_RUN_MS) return []
  return [
    {
      key: `${f.id}|${f.version}|no-run`,
      line: `${nameOf(f)}: 3 日たっても通しの結果が無い。GitHub Actions の ${RUNS_WORKFLOW} を見る`,
    },
  ]
}

// まだ知らせていない事の文と、新しい印。印は、今も続いている事の分だけを残す。
// 今確かめられない物は、前の印も残す（確かめられるように戻ったとき、同じ事をまた知らせない）
export function untold(state: WatchState, now: number): { text?: string; told: string[] } {
  const problems = (state.report?.found ?? []).flatMap(f => [...problemsOf(f, now), ...runProblems(f, state, now)])
  const last = state.report?.at ?? state.since
  if (now - Date.parse(last) >= STOPPED_MS)
    problems.push({
      key: `stopped|${last}`,
      line: `見回りの新しい結果が ${last} から無い。GitHub Actions の ${WORKFLOW} が止まっていないか、手元の gh が読めるかを見る`,
    })
  const fresh = problems.filter(p => !state.told.includes(p.key))
  const lost = (state.report?.found ?? []).filter(f => f.state === "unreadable").map(f => `${f.id}|`)
  const kept = state.told.filter(k => lost.some(id => k.startsWith(id)))
  const told = [...new Set([...problems.map(p => p.key), ...kept])]
  if (fresh.length === 0) return { told }
  const text = [
    "AI の新しい版の見回りで、matomezu との連携が壊れたかもしれない事が見つかった（「通し」のほかは、起動していない。名前が消えても、動くことはある）:",
    ...fresh.map(p => `- ${p.line}`),
    "見方と直し方は eval/environments の README の「新しい版の見回り」。起票するかをユーザーに聞く",
  ].join("\n")
  return { text, told }
}

function gh(cwd: string, args: string[]): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn("gh", args, { cwd, timeout: GH_LIMIT_MS, stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    let err = ""
    child.stdout.setEncoding("utf8").on("data", s => {
      out += s
    })
    child.stderr.setEncoding("utf8").on("data", s => {
      err += s
    })
    child.on("error", fail)
    child.on("close", code => (code === 0 ? done(out) : fail(new Error(`gh ${args[1]}: ${err.trim() || code}`))))
  })
}

// フォークのプルリクエストは、main という名前の枝でワークフローを書き換え、同じ名前の結果を残せる。main でだけ始まる event に絞る
const OURS = ["schedule", "workflow_run", "workflow_dispatch"]
// main の回の id（新しい順）
async function runsOf(cwd: string, workflow: string, status: string): Promise<number[]> {
  const list = ["run", "list", "--workflow", workflow, "--branch", "main", "--status", status, "--limit", "20"]
  const got = JSON.parse(await gh(cwd, [...list, "--json", "databaseId,event"])) as {
    databaseId: number
    event: string
  }[]
  return got.filter(r => OURS.includes(r.event)).map(r => r.databaseId)
}

async function download(cwd: string, run: number, artifact: string, file: string): Promise<unknown> {
  const dir = mkdtempSync(join(tmpdir(), "ai-updates-"))
  try {
    await gh(cwd, ["run", "download", String(run), "--name", artifact, "--dir", dir])
    return JSON.parse(readFileSync(join(dir, file), "utf8"))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

type News = Pick<WatchState, "run" | "report" | "runsRun" | "runs">

// 前に読んだ回より新しい、見回りの結果
async function latestReport(cwd: string, had?: WatchState): Promise<News> {
  const run = (await runsOf(cwd, WORKFLOW, "success"))[0]
  if (run === undefined || run === had?.run) return {}
  return { run, report: (await download(cwd, run, ARTIFACT, "ai-updates.json")) as Report }
}

// 前に読んだ回より新しい、通しの結果。始めずに終わった回には、結果が無い
async function latestRuns(cwd: string, had?: WatchState): Promise<News> {
  const all = await runsOf(cwd, RUNS_WORKFLOW, "completed")
  const kept = JSON.parse(
    await gh(cwd, ["api", `repos/{owner}/{repo}/actions/artifacts?name=${RUNS_ARTIFACT}&per_page=50`]),
  ) as {
    artifacts: { expired: boolean; workflow_run: { id: number } | null }[]
  }
  const run = all.find(id => kept.artifacts.some(a => !a.expired && a.workflow_run?.id === id))
  if (run === undefined || run === had?.runsRun) return {}
  return { runsRun: run, runs: cleanRuns(await download(cwd, run, RUNS_ARTIFACT, RUNS)) }
}

const READS = [latestReport, latestRuns]

const PAGE_ASK = "-ai-updates-page"

// 表の中身が変わっていれば、書き直しの頼みをテスター宛てに 1 つ置く（送っていない古い頼みは消す）。返すのは今の表の印
function askPage(common: string, report: Report, runs: Runs, shown: string | undefined, now: number): string {
  const mark = Bun.hash(tableOf(report, readChecked(), mergeRuns(localRuns(queueDir(common)), runs))).toString(16)
  if (mark === shown) return mark
  const dir = resultsDir(common)
  for (const f of existsSync(dir) ? readdirSync(dir) : [])
    if (f.endsWith(`${PAGE_ASK}.json`)) rmSync(join(dir, f), { force: true })
  const text = `見回りの表を書き直す（テスターの手順の「見回りの表」）: ページ ${PAGE}、結果 ${stateFile(common)}`
  writeResult(common, { id: `${now}${PAGE_ASK}`, at: new Date(now).toISOString(), to: TESTER, text })
  return mark
}

const stateFile = (common: string) => join(queueDir(common), "ai-updates.json")

function readState(common: string): WatchState | undefined {
  try {
    return JSON.parse(readFileSync(stateFile(common), "utf8")) as WatchState
  } catch {
    return undefined
  }
}

// READ_EVERY_MS に 1 度だけ GitHub を読み、知らせを results に置く。見張りは結果が出るたびに起こし直されるので、読んだ時刻はファイルに残す
export async function updatesWatch(
  common: string,
  main: string,
  reads: ((main: string, had?: WatchState) => Promise<News>)[] = READS,
  now = Date.now(),
): Promise<void> {
  const at = new Date(now).toISOString()
  const had = readState(common)
  if (had && now - Date.parse(had.tried) < READ_EVERY_MS) return
  let state: WatchState = { since: at, told: [], runsSince: at, ...had, tried: at }
  let failed: unknown
  // 片方が読めなくても、もう片方は使う
  for (const read of reads) {
    try {
      state = { ...state, ...(await read(main, had)) }
    } catch (e) {
      failed ??= e
    }
  }
  const { text, told } = untold(state, now)
  const message: Message | undefined = text ? { id: `${now}-ai-updates`, at, to: MANAGER, text } : undefined
  if (message) writeResult(common, message)
  state = { ...state, told }
  // 表を作れなくても、読んだ時刻と知らせた印は残す（残らないと、見張りが回るたびに同じ知らせを置く）
  try {
    if (state.report) state.shown = askPage(common, state.report, state.runs ?? {}, state.shown, now)
  } catch (e) {
    failed ??= e
  }
  writeAtomic(stateFile(common), state)
  if (failed) throw failed
}
