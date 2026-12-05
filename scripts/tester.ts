// テスターのスクリプト。マージ用ブランチ integration の先頭で全部のテストを流し、通れば main をそこまで fast-forward して push し、開発の常駐を作り直す。
// テスターの AI がバックグラウンドで流し、1 回の区切りごとに書き出し（TesterReport の json）を標準出力に出して終わる。AI はそれで送り、また流す
//   bun scripts/tester.ts [--main <dir>] [--queue <dir>] [--port <ポート>] [--no-rebuild] [--no-push] [--poll <秒>]
//   --main: main を checkout している worktree（既定はこのスクリプトのあるリポジトリ）
//   --queue: テストを流す worktree（既定は main の worktree の隣の matomezu-merge-queue。無ければ作る）
//   --port: 作り直す開発の常駐の待ち受け（既定は、main の .dev-home の常駐が server.json に書いたポート）
//   --poll: integration の動きを見る間（秒。既定は 20）
// 進め方
//   1. main が integration の祖先でなければ、main-side で止める
//   2. 落としたと決めたマージ（状態の red）が期限（決めてから DEADLINE_HOURS 時間か、上に DEADLINE_STACK 件積まれた）を過ぎていれば、
//      integration にそのマージを戻すコミットを積み、reverted を書き出す
//   3. integration の先頭が前に流した先頭と同じなら、動くか期限が来るまで待つ
//   4. テストのロック（queueLock）を持って、先頭で全部のテストを流す（merge-queue.ts の testAll。落ちたテストは 1 回流し直す）
//   5. 流し直しても落ちた物（本物）が無ければ、mainLock を持って main を先頭まで ff し、push と作り直しをして passed を書き出す。
//      流し直して通った物（揺れ）は数え、同じテストが FLAKY_AGAIN 回揺れたら flakyAgain に出す（main_manager に回す）
//   6. 本物の落ちのうち、前から落ちている物（red）でない物は、main から先頭までの first-parent の並びを半分ずつで探し、
//      テストごとに、はじめて落ちたマージを決める（bisect）。決めたマージの宛先とテストを failed に書き出し、red に足す。
//      決められない物（main でも落ちる・決めた所で流し直すと通る・メモリの上限で止められた・bun install が落ちた）は undecided に書き出す
// 状態（前に流した先頭・red・揺れた数）は queueDir の tester/state.json に持つ。書き出しは tester/last.json にも残す。
// HISTORY には、red（赤くなった）・green（戻った）・main（main を進めた）・reverted を足す（赤い時間を測るため）
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import {
  type Addressee,
  advance,
  CASES,
  type Entry,
  entriesBetween,
  INTEGRATION_REF,
  isAncestor,
  isRequest,
  NO_TICKET,
  pushIntegration,
  refOf,
  revertOnto,
} from "./integration"
import { capped, capResult } from "./mem-cap"
import {
  appendHistory,
  commonDir,
  describe,
  devPort,
  ensureQueue,
  type Failure,
  fastForward,
  git,
  type Options,
  type Plan,
  type Pushed,
  pushMain,
  queueDir,
  queueLock,
  rebuild,
  run,
  STEPS,
  type Step,
  type StepResult,
  short,
  testAll,
  withLock,
  withMainLock,
} from "./merge-queue"

// 落としたと決めてから、直しが入らずに revert するまでの時間と、上に積まれる件数
export const DEADLINE_HOURS = 2
export const DEADLINE_STACK = 6
// 同じテストがこの回数揺れたら main_manager に回す
export const FLAKY_AGAIN = 2
// 宛先の無い落ち（チケットの無い頼み・頼みでないコミット）を送る先
export const MANAGER = "main_manager"
// テスターはいつも全部を流す
export const FULL: Plan = { e2e: true, net: true, full: true }

// 落としたと決めたマージ。keys は落ちたテスト（keyOf）
export type Red = { merge: string; failures: Failure[]; decidedAt: string; logs: string }
export type TesterState = {
  // 前に全部を流した integration の先頭
  tested?: string
  // integrated を書き出し終えた先頭
  reported?: string
  red: Red[]
  // integration が赤くなった時刻（main を進めた回に HISTORY の green を足して消す）
  redSince?: string
  // 揺れたテスト（keyOf）ごとの、まだ回していない数
  flaky: Record<string, number>
}

// 送る先の付いた頼み。to は送るワークルーム（チケットの無い頼みは main_manager）
export type Sent = { merge: string; to: string; addressee?: Addressee }
export type Culprit = Sent & { failures: Failure[]; logs: string; deadline: { at: string; stacked: number; k: number } }
export type Reverted = Sent & { revert: string; failures: Failure[] }
export type Undecided = { why: string; failures: Failure[]; logs: string }

export type TesterKind = "passed" | "failed" | "reverted" | "undecided" | "main-side"

// 1 回の区切りの書き出し。テスターの AI が読む
export type TesterReport = {
  kind: TesterKind
  at: string
  integration: string
  main: string
  // 前の書き出しのあとに integration に入った頼み（チケットをテスト中へ）
  integrated: Sent[]
  // main に入った頼み（チケットを完了へ）
  entered?: Sent[]
  // 新しく落としたと決めたマージ（担当に直しを頼む）
  culprits?: Culprit[]
  // 前から落ちていて、まだ直っていないマージ
  red?: Culprit[]
  // 期限を過ぎて戻したマージ（チケットを担当に戻す）
  reverted?: Reverted[]
  undecided?: Undecided[]
  // 流し直して通った物と、同じテストが FLAKY_AGAIN 回揺れた物（main_manager に回す）
  flaky?: Failure[]
  flakyAgain?: Failure[]
  // main に入った物が指摘改善事例を変えた（main_manager に知らせる）
  cases?: boolean
  pushed?: Pushed
  rebuilt?: string[]
  // main-side の理由
  why?: string
}

// テストの見分け。流し直せる段（落ちたテストだけを流せる段）はテストごと、ほかは段ごと
export const keyOf = (f: Failure, stepRerun: boolean) => (stepRerun && f.title !== "" ? describe(f) : f.step)

export const sentOf = (e: Entry): Sent => ({
  merge: e.sha,
  to: e.addressee && e.addressee.ticket !== NO_TICKET && !e.reverts ? e.addressee.workroom : MANAGER,
  ...(e.addressee ? { addressee: e.addressee } : {}),
})

// ---- 半分ずつで探す ----

// point でテスト keys を流し、落ちた物を返す。メモリの上限で止められたら stopped、bun install が落ちたら install
export type Probe = (point: string, keys: string[]) => Promise<Set<string> | "stopped" | "install">

const unrun = { stopped: "メモリの上限で止められた", install: "bun install が落ちた" } as const

export type Bisected = { culprits: Map<string, string[]>; undecided: { keys: string[]; why: string }[] }

// points は main（base）のあとの first-parent の並び（古い順。最後が先頭で、keys はそこで落ちた）。
// base では keys が通ったとする（前に全部が通った地点）。テストごとに、はじめて落ちた point を決める。
// 決めた point でもう一度流し（通れば揺れの疑い）、はじめの point なら base でも流す（落ちれば main でも落ちる）
export async function bisect(base: string, points: string[], keys: string[], probe: Probe): Promise<Bisected> {
  const found = new Map<number, string[]>()
  const undecided: Bisected["undecided"] = []
  const search = async (lo: number, hi: number, ks: string[]): Promise<void> => {
    if (ks.length === 0) return
    if (hi - lo === 1) {
      found.set(hi, [...(found.get(hi) ?? []), ...ks])
      return
    }
    const mid = Math.floor((lo + hi) / 2)
    const r = await probe(points[mid] ?? "", ks)
    if (typeof r === "string") {
      undecided.push({ keys: ks, why: unrun[r] })
      return
    }
    await search(
      lo,
      mid,
      ks.filter(k => r.has(k)),
    )
    await search(
      mid,
      hi,
      ks.filter(k => !r.has(k)),
    )
  }
  await search(-1, points.length - 1, keys)
  const culprits = new Map<string, string[]>()
  for (const [i, ks] of [...found].sort((a, b) => a[0] - b[0])) {
    const point = points[i] ?? ""
    const again = await probe(point, ks)
    if (typeof again === "string") {
      undecided.push({ keys: ks, why: unrun[again] })
      continue
    }
    const passed = ks.filter(k => !again.has(k))
    if (passed.length > 0) undecided.push({ keys: passed, why: `${short(point)} で流し直すと通った（揺れの疑い）` })
    let still = ks.filter(k => again.has(k))
    if (i === 0 && still.length > 0) {
      const atBase = await probe(base, still)
      const onMain = typeof atBase === "string" ? still : still.filter(k => atBase.has(k))
      if (onMain.length > 0)
        undecided.push({
          keys: onMain,
          why: typeof atBase === "string" ? unrun[atBase] : "main でも落ちる（main の側か環境）",
        })
      still = still.filter(k => !onMain.includes(k))
    }
    if (still.length > 0) culprits.set(point, still)
  }
  return { culprits, undecided }
}

// ---- 期限 ----

// red の期限の時刻と、上に積まれた頼みの数
export function deadlineOf(r: Red, above: Entry[]): { at: string; stacked: number; k: number } {
  return {
    at: new Date(Date.parse(r.decidedAt) + DEADLINE_HOURS * 3600_000).toISOString(),
    stacked: above.filter(isRequest).length,
    k: DEADLINE_STACK,
  }
}

export const overdue = (d: { at: string; stacked: number; k: number }, now: Date) =>
  now.getTime() >= Date.parse(d.at) || d.stacked >= d.k

// ---- 状態と書き出し ----

const testerDir = (common: string) => join(queueDir(common), "tester")
const stateFile = (common: string) => join(testerDir(common), "state.json")

export function loadState(common: string): TesterState {
  const f = stateFile(common)
  if (!existsSync(f)) return { red: [], flaky: {} }
  return { red: [], flaky: {}, ...(JSON.parse(readFileSync(f, "utf8")) as Partial<TesterState>) }
}

function saveState(common: string, s: TesterState): void {
  mkdirSync(testerDir(common), { recursive: true })
  writeFileSync(stateFile(common), JSON.stringify(s, null, 2))
}

// 今わかっている落ちたテスト。merge-request.ts の確かめが数えない
export const knownFailures = (common: string): Failure[] => loadState(common).red.flatMap(r => r.failures)

// ---- 流す ----

type StepOf = { step: Step; rerunnable: boolean }

// 段の名前から、流す段
function stepOf(name: string): StepOf | undefined {
  const light = STEPS.light.find(s => s.step === name)
  const step = light ?? (name === "go" ? STEPS.go(FULL) : name === "e2e" ? STEPS.e2e(FULL) : undefined)
  return step ? { step, rerunnable: step.rerun !== undefined } : undefined
}

// テストを流す worktree の point で、落ちたテストだけを流す Probe。failures は先頭で落ちた物（keyOf で引く）
export function probeIn(queue: string, logs: string, failures: Map<string, Failure>): Probe {
  return async (point, keys) => {
    const dir = join(logs, "bisect", short(point))
    mkdirSync(dir, { recursive: true })
    git(queue, "checkout", "-q", "-f", "--detach", point)
    const failed = new Set<string>()
    if ((await run(STEPS.install, queue, join(dir, "install.log"))) !== 0) return "install"
    const byStep = new Map<string, string[]>()
    for (const k of keys) {
      const f = failures.get(k)
      if (f) byStep.set(f.step, [...(byStep.get(f.step) ?? []), k])
    }
    for (const [name, ks] of byStep) {
      const s = stepOf(name)
      if (!s) {
        for (const k of ks) failed.add(k)
        continue
      }
      const fs = ks.map(k => failures.get(k)).filter((f): f is Failure => f !== undefined)
      const cmds = (s.rerunnable && fs.every(f => f.title !== "") && s.step.rerun?.(fs)) || [s.step.cmd]
      const env = s.step.env?.(dir) ?? {}
      for (const [i, cmd] of cmds.entries()) {
        const log = join(dir, `${name}.${i}.log`)
        const code = await run(s.step.memGB === undefined ? cmd : capped(cmd, s.step.memGB), queue, log, env)
        if (code === 0) continue
        const out = readFileSync(log, "utf8")
        const cap = capResult(out)
        if (cap && cap.oomKill > 0) return "stopped"
        const seen = new Set(s.step.failures(out, dir).map(f => keyOf(f, s.rerunnable)))
        const hit = ks.filter(k => seen.has(k))
        // 落ちたのに、どのテストか読めなければ、流した物を全部落ちとする
        for (const k of hit.length > 0 ? hit : ks) failed.add(k)
      }
    }
    return failed
  }
}

export type TesterOptions = Pick<Options, "main" | "queue" | "addr" | "logs" | "rebuild" | "push"> & { pollMs: number }

// 流し直しても落ちた物（本物）と、流し直して通った物（揺れ）
export function sortFailures(results: StepResult[]): { real: Map<string, Failure>; flaky: Failure[] } {
  const real = new Map<string, Failure>()
  const flaky: Failure[] = []
  for (const r of results) {
    if (r.ok) continue
    const rerunnable = stepOf(r.step)?.rerunnable ?? false
    if (r.rerun === "passed") {
      flaky.push(...r.failures)
      continue
    }
    const fs = r.failures.length > 0 ? r.failures : [{ step: r.step, where: "", title: "" }]
    for (const f of fs) real.set(keyOf(f, rerunnable), f)
  }
  return { real, flaky }
}

// 揺れを数え、FLAKY_AGAIN 回になった物を返す（数は 0 に戻す）
export function countFlaky(s: TesterState, flaky: Failure[]): Failure[] {
  const again: Failure[] = []
  for (const f of flaky) {
    const k = describe(f)
    const n = (s.flaky[k] ?? 0) + 1
    if (n >= FLAKY_AGAIN) {
      again.push(f)
      delete s.flaky[k]
    } else s.flaky[k] = n
  }
  return again
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// once に差し込む物。テストは作り物を渡す（既定は時計・全部のテスト・テストを流す worktree の probeIn）
export type TesterDeps = {
  now: () => Date
  sleep: (ms: number) => Promise<void>
  test: (queue: string, logs: string, plan: Plan) => Promise<StepResult[]>
  probeOf: (queue: string, logs: string, failures: Map<string, Failure>) => Probe
}
const DEPS: TesterDeps = {
  now: () => new Date(),
  sleep: async ms => {
    await sleep(ms)
  },
  test: testAll,
  probeOf: probeIn,
}

// red の、先頭までの並びの中での宛先と期限
function culpritOf(r: Red, entries: Entry[]): Culprit {
  const at = entries.findIndex(e => e.sha === r.merge)
  const e = entries[at]
  return {
    ...(e ? sentOf(e) : { merge: r.merge, to: MANAGER }),
    failures: r.failures,
    logs: r.logs,
    deadline: deadlineOf(r, at < 0 ? [] : entries.slice(at + 1)),
  }
}

// 1 回の区切りを流して書き出しを返す。待つ（期限か先頭の動き）→ 流す（テストと bisect）→ 決める（状態と書き出し）。状態は出口で 1 回だけ保存する
export async function once(o: TesterOptions, deps: Partial<TesterDeps> = {}): Promise<TesterReport> {
  const d = { ...DEPS, ...deps }
  const common = commonDir(o.main)
  const state = loadState(common)
  // integrated の始まり。main はこの回で進むので、始めの main で決める
  const from = git(o.main, "rev-parse", "refs/heads/main")
  const decided = await decide(o, d, state, await waitTip(o, d, state))
  const tip = refOf(o.main, INTEGRATION_REF) ?? ""
  const since = state.reported && isAncestor(o.main, state.reported, tip) ? state.reported : from
  const integrated = tip ? entriesBetween(o.main, since, tip).filter(isRequest).map(sentOf) : []
  state.reported = tip || state.reported
  saveState(common, state)
  return {
    kind: decided.kind,
    at: d.now().toISOString(),
    integration: tip,
    main: git(o.main, "rev-parse", "refs/heads/main"),
    integrated,
    ...decided.rest,
  }
}

type Decided = { kind: TesterKind; rest: Partial<TesterReport> }
type Waited = { kind: "stop"; why: string } | { kind: "due"; due: Culprit[] } | { kind: "moved"; tip: string }

// 期限を過ぎた red が出るか、先頭が前に流した先頭から動くまで待つ
async function waitTip(o: TesterOptions, d: TesterDeps, state: TesterState): Promise<Waited> {
  for (;;) {
    const tip = refOf(o.main, INTEGRATION_REF)
    if (!tip) return { kind: "stop", why: "integration が無い（merge-request.ts が初めの頼みで作る）" }
    const main = git(o.main, "rev-parse", "refs/heads/main")
    if (!isAncestor(o.main, main, tip))
      return { kind: "stop", why: "main が integration の祖先でない（main が integration の外で動いた）" }
    const entries = entriesBetween(o.main, main, tip)
    const due = state.red.map(r => culpritOf(r, entries)).filter(c => overdue(c.deadline, d.now()))
    if (due.length > 0) return { kind: "due", due }
    if (tip !== state.tested) return { kind: "moved", tip }
    await d.sleep(o.pollMs)
  }
}

async function decide(o: TesterOptions, d: TesterDeps, state: TesterState, w: Waited): Promise<Decided> {
  if (w.kind === "stop") return { kind: "main-side", rest: { why: w.why } }
  if (w.kind === "due") return revertDue(o, d, state, w.due)
  const common = commonDir(o.main)
  const tip = w.tip
  const base = git(o.main, "rev-parse", "refs/heads/main")
  const logs = join(o.logs, short(tip))
  ensureQueue(o.main, o.queue)
  const tested = await withLock(queueLock(common), async () => {
    git(o.queue, "checkout", "-q", "-f", "--detach", tip)
    const results = await d.test(o.queue, logs, FULL)
    const { real, flaky } = sortFailures(results)
    const fresh = new Map([...real].filter(([k]) => !state.red.some(r => r.failures.some(f => knownKey(f) === k))))
    const bisected =
      fresh.size > 0
        ? await bisect(
            base,
            entriesBetween(o.main, base, tip).map(e => e.sha),
            [...fresh.keys()],
            d.probeOf(o.queue, logs, fresh),
          )
        : undefined
    return { results, real, flaky, fresh, bisected }
  })
  const at = d.now()
  const flakyAgain = countFlaky(state, tested.flaky)
  const flakyPart = {
    ...(tested.flaky.length > 0 ? { flaky: tested.flaky } : {}),
    ...(flakyAgain.length > 0 ? { flakyAgain } : {}),
  }
  for (const f of tested.flaky) appendHistory(common, at, "-", tip, "flaky", describe(f))

  // 直った red を外す。落ちの段が今回流れて通ったときだけ（軽い段や go が落ちて流れなかった段の red は残す）
  const ran = new Set(tested.results.map(r => r.step))
  state.red = state.red.filter(r => r.failures.some(f => !ran.has(f.step) || tested.real.has(knownKey(f))))

  if (tested.real.size === 0) {
    const passed = await pass(o, state, base, tip, at)
    return { kind: passed.kind, rest: { ...passed.rest, ...flakyPart } }
  }
  state.tested = tip
  state.redSince ??= at.toISOString()
  const fresh = (keys: string[]) => keys.map(k => tested.fresh.get(k)).filter((f): f is Failure => f !== undefined)
  const added: Red[] = [...(tested.bisected?.culprits ?? [])].map(([merge, keys]) => ({
    merge,
    failures: fresh(keys),
    decidedAt: at.toISOString(),
    logs,
  }))
  state.red.push(...added)
  const entries = entriesBetween(o.main, base, tip)
  const culprits = added.map(r => culpritOf(r, entries))
  for (const c of culprits)
    appendHistory(common, at, c.addressee?.branch ?? "-", c.merge, "red", c.failures.map(describe).join("、"))
  const undecided: Undecided[] = (tested.bisected?.undecided ?? []).map(u => ({
    why: u.why,
    failures: fresh(u.keys),
    logs,
  }))
  for (const u of undecided)
    appendHistory(common, at, "-", tip, "undecided", `${u.why} ${u.failures.map(describe).join("、")}`)
  const red = state.red.filter(r => !added.includes(r)).map(r => culpritOf(r, entries))
  return {
    kind: culprits.length === 0 && undecided.length > 0 ? "undecided" : "failed",
    rest: {
      ...(culprits.length > 0 ? { culprits } : {}),
      ...(red.length > 0 ? { red } : {}),
      ...(undecided.length > 0 ? { undecided } : {}),
      ...flakyPart,
    },
  }
}

// red の落ちを、先頭の結果（sortFailures の real）の見分けで引く。merge-request.ts の確かめも同じ見分けで数えない物を決める
export function knownKey(f: Failure): string {
  return keyOf(f, stepOf(f.step)?.rerunnable ?? false)
}

// main を先頭まで ff し、push と作り直しをする。ff できなければ tested を進めず、次の回にまた流す
async function pass(o: TesterOptions, state: TesterState, base: string, tip: string, at: Date): Promise<Decided> {
  const common = commonDir(o.main)
  const entered = entriesBetween(o.main, base, tip).filter(isRequest).map(sentOf)
  const done = await withMainLock(common, async () => {
    const ff = fastForward(o.main, base, tip)
    if (ff !== "done") return { ff }
    const pushed = o.push ? pushMain(o.main) : undefined
    const rebuilt = o.rebuild ? await rebuild(o, base, tip) : []
    return { ff, pushed, rebuilt }
  })
  if (done.ff !== "done")
    return {
      kind: "main-side",
      rest: {
        why: {
          moved: "main がテストの間に動いた",
          dirty: "main の worktree の追跡するファイルに未コミットがある",
          failed: "main を fast-forward できなかった",
        }[done.ff],
      },
    }
  state.tested = tip
  state.red = []
  if (state.redSince) appendHistory(common, at, "-", tip, "green", `${state.redSince} から`)
  delete state.redSince
  appendHistory(common, at, "-", tip, "main", `${entered.length} 件`)
  const cases = git(o.main, "diff", "--name-only", base, tip).split("\n").includes(CASES)
  return {
    kind: "passed",
    rest: {
      entered,
      ...(cases ? { cases } : {}),
      ...(done.pushed ? { pushed: done.pushed } : {}),
      ...(done.rebuilt && done.rebuilt.length > 0 ? { rebuilt: done.rebuilt } : {}),
    },
  }
}

async function revertDue(o: TesterOptions, d: TesterDeps, state: TesterState, due: Culprit[]): Promise<Decided> {
  const common = commonDir(o.main)
  const reverted: Reverted[] = []
  const undecided: Undecided[] = []
  for (const c of due) {
    for (let tries = 0; ; tries++) {
      const tip = refOf(o.main, INTEGRATION_REF) ?? ""
      const entry = entriesBetween(o.main, git(o.main, "rev-parse", "refs/heads/main"), tip).find(
        e => e.sha === c.merge,
      )
      if (!entry) break
      const r = revertOnto(o.main, tip, entry)
      if (r.kind === "conflict") {
        undecided.push({ why: `期限を過ぎたが戻せない（${r.files.join("、")}）`, failures: c.failures, logs: c.logs })
        break
      }
      if (advance(o.main, r.sha, tip)) {
        reverted.push({
          merge: c.merge,
          to: c.to,
          ...(c.addressee ? { addressee: c.addressee } : {}),
          revert: r.sha,
          failures: c.failures,
        })
        appendHistory(common, d.now(), c.addressee?.branch ?? "-", c.merge, "reverted", short(r.sha))
        break
      }
      if (tries >= 3) {
        undecided.push({ why: "期限を過ぎたが integration が動き続けて戻せない", failures: c.failures, logs: c.logs })
        break
      }
    }
    state.red = state.red.filter(r => r.merge !== c.merge)
  }
  if (o.push) pushIntegration(o.main)
  return {
    kind: reverted.length > 0 ? "reverted" : "undecided",
    rest: {
      ...(reverted.length > 0 ? { reverted } : {}),
      ...(undecided.length > 0 ? { undecided } : {}),
    },
  }
}

// ---- 入口 ----

export const TESTER_USAGE =
  "bun scripts/tester.ts [--main <dir>] [--queue <dir>] [--port <ポート>] [--no-rebuild] [--no-push] [--poll <秒>]"

function parseArgs(argv: string[]): TesterOptions | undefined {
  let main = dirname(import.meta.dir)
  let queue: string | undefined
  let port: string | undefined
  let rebuildOn = true
  let push = true
  let poll = 20
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--main") main = resolve(argv[++i] ?? "")
    else if (a === "--queue") queue = resolve(argv[++i] ?? "")
    else if (a === "--port") port = argv[++i]
    else if (a === "--no-rebuild") rebuildOn = false
    else if (a === "--no-push") push = false
    else if (a === "--poll") poll = Number(argv[++i])
    else return undefined
  }
  if (!Number.isFinite(poll) || poll <= 0) return undefined
  return {
    main,
    queue: queue ?? join(dirname(main), "matomezu-merge-queue"),
    addr: `127.0.0.1:${port ?? devPort(main)}`,
    logs: queueDir(commonDir(main)),
    rebuild: rebuildOn,
    push,
    pollMs: poll * 1000,
  }
}

if (import.meta.main) {
  // テストのロックを持って流すので、中で queue-lock.ts が流れてもロックを取らせない
  process.env.MERGE_QUEUE_LOCKED = "1"
  const o = parseArgs(process.argv.slice(2))
  if (!o) {
    console.error(TESTER_USAGE)
    process.exit(2)
  }
  if (git(o.main, "symbolic-ref", "-q", "HEAD") !== "refs/heads/main") {
    console.error(`${o.main} は main を checkout していない（--main で main の worktree を渡す）`)
    process.exit(2)
  }
  const r = await once(o)
  const common = commonDir(o.main)
  mkdirSync(testerDir(common), { recursive: true })
  writeFileSync(join(testerDir(common), "last.json"), JSON.stringify(r, null, 2))
  console.log(JSON.stringify(r, null, 2))
  process.exit(r.kind === "passed" ? 0 : 1)
}
