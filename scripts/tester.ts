// テスターのスクリプト。マージ用ブランチ integration の先頭で全部のテストを流し、通れば main をそこまで fast-forward して push し、開発の常駐を作り直す。
// テスターの AI がバックグラウンドで流し、1 回の区切りごとに書き出し（TesterReport の json）を標準出力に出して終わる。AI はそれで送り、また流す
//   bun scripts/tester.ts [--main <dir>] [--queue <dir>] [--port <ポート>] [--no-rebuild] [--no-push] [--poll <秒>]
//   --main: main を checkout している worktree（既定は、このスクリプトのあるリポジトリの worktree から探す）
//   --queue: テストを流す worktree（既定は main の worktree の隣の matomezu-merge-queue。無ければ作る）
//   --port: 作り直す開発の常駐の待ち受け（既定は、main の .dev-home の常駐が server.json に書いたポート）
//   --poll: integration の動きを見る間（秒。既定は 20）
// 進め方
//   1. main が integration の祖先でなければ、main-side で止める
//   2. 落としたと決めたマージ（状態の red）が期限（決めてから DEADLINE_HOURS 時間か、上に DEADLINE_STACK 件積まれた）を過ぎていれば、
//      integration にそのマージを戻すコミットを積み、reverted を書き出す。戻せなければ red に stuck の印を付けて残し、stuck を書き出す
//      （戻し直さない。main_manager が直すか戻して、先頭で通れば消える）
//   3. integration の先頭が前に流した先頭と同じなら、動くか期限が来るまで待つ
//   4. 先頭が動いて新しい頼みが入っていれば、テストの前に integrated だけを書き出して終わる（チケットをテスト中へ）。テストは次の回
//   5. テストのロック（queueLock）を持って、先頭で全部のテストを流す（merge-queue.ts の testAll。落ちたテストは 1 回流し直す）
//   6. 流し直しても落ちた物（本物）が無ければ、mainLock を持って main を先頭まで ff し、push と作り直しをして passed を書き出す。
//      ff できなければ main-side を書き出し、次の回に同じ先頭をまた流す。
//      流し直して通った物（揺れ）は数え、同じテストが FLAKY_AGAIN 回揺れたら flakyAgain に出す（main_manager に回す）
//   7. 本物の落ちのうち、前から知っている物（red と main の側の落ち）でない物は、main から先頭までの first-parent の並びを半分ずつで探し、
//      テストごとに、はじめて落ちたマージを決める（bisect）。決めたマージの宛先とテストを failed に書き出し、red に足す。
//      決められない物（main でも落ちる・決めた所で流し直すと通る・メモリの上限で止められた・bun install が落ちた）は undecided に書き出し、
//      main の側の落ちとして持つ。red と main の側の落ちは、その段が流れて通ったら消す
// lint と typecheck は誤りをファイルと誤りの文で見分け、ほかは落ちたテストで見分ける（keyOf）。
// 状態（前に流した先頭・red・main の側の落ち・揺れた数）は queueDir の tester/state.json に持つ。書き出しは tester/last.json にも残す。
// HISTORY には、red（赤くなった）・green（戻った）・main（main を進めた）・reverted・stuck・undecided・flaky を足す（赤い時間を測るため）
import { spawnSync } from "node:child_process"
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
// stuck は期限を過ぎたが戻せなかった物（main_manager の手当てを待ち、戻し直さない）
export type Red = { merge: string; failures: Failure[]; decidedAt: string; logs: string; stuck?: true }
export type TesterState = {
  // 前に全部を流した integration の先頭
  tested?: string
  // integrated を書き出し終えた先頭
  reported?: string
  red: Red[]
  // 落としたマージを決められなかった落ち（main でも落ちる・流し直すと通った・流せなかった）。main の側の落ちとして持ち、先頭で通ったら消す
  mainSide: Failure[]
  // integration が赤くなった時刻（main を進めた回に HISTORY の green を足して消す）
  redSince?: string
  // 揺れたテスト（keyOf）ごとの、まだ回していない数
  flaky: Record<string, number>
}

// 送る先の付いた頼み。to は送るワークルーム（チケットの無い頼みは main_manager）
export type Sent = { merge: string; to: string; addressee?: Addressee }
export type Culprit = Sent & { failures: Failure[]; logs: string; deadline: { at: string; stacked: number; k: number } }
// revert は戻したコミット（also があれば、その最後）。also は一緒に戻した、同じチケットのあとの頼み（新しい順）
export type Reverted = Sent & { revert: string; also?: string[]; failures: Failure[] }
export type Undecided = { why: string; failures: Failure[]; logs: string }
export type Stuck = Culprit & { why: string }

export type TesterKind = "integrated" | "passed" | "failed" | "reverted" | "stuck" | "undecided" | "main-side"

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
  // 期限を過ぎたが戻せなかったマージ（main_manager に回す。戻せないと決めた回に 1 度だけ出す）
  stuck?: Stuck[]
  // 落としたマージを決められなかった落ち（main_manager に回す。決められなかった回に 1 度だけ出す）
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

// テストの見分け。流し直せる段（落ちたテストだけを流せる段）と、誤りをファイルで読める段（lint・typecheck）はテストか誤りごと、ほかは段ごと
export const keyOf = (f: Failure, stepRerun: boolean) =>
  f.title !== "" && (stepRerun || f.where !== "") ? describe(f) : f.step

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

// 同じチケットの頼みか（チケットの無い頼みは、どれとも同じでない）
const sameTicket = (a: Addressee | undefined, b: Addressee | undefined) =>
  a !== undefined && b !== undefined && a.ticket !== NO_TICKET && a.ticket === b.ticket

// red の期限の時刻と、上に積まれた頼みの数。数えるのは別のチケットの頼みだけ（同じチケットの直しで期限を早めない）。
// ticket は落としたマージの宛先
export function deadlineOf(r: Red, above: Entry[], ticket?: Addressee): { at: string; stacked: number; k: number } {
  return {
    at: new Date(Date.parse(r.decidedAt) + DEADLINE_HOURS * 3600_000).toISOString(),
    stacked: above.filter(e => isRequest(e) && !sameTicket(ticket, e.addressee)).length,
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
  if (!existsSync(f)) return { red: [], mainSide: [], flaky: {} }
  return { red: [], mainSide: [], flaky: {}, ...(JSON.parse(readFileSync(f, "utf8")) as Partial<TesterState>) }
}

function saveState(common: string, s: TesterState): void {
  mkdirSync(testerDir(common), { recursive: true })
  writeFileSync(stateFile(common), JSON.stringify(s, null, 2))
}

// 今わかっている落ちたテスト（red と main の側の落ち）。merge-request.ts の確かめが数えない
export const knownFailures = (common: string): Failure[] => {
  const s = loadState(common)
  return [...s.red.flatMap(r => r.failures), ...s.mainSide]
}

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
        const seen = new Set(s.step.failures(out, dir, queue).map(f => keyOf(f, s.rerunnable)))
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
    deadline: deadlineOf(r, at < 0 ? [] : entries.slice(at + 1), e?.addressee),
  }
}

// 1 回の区切りを流して書き出しを返す。待つ（期限か先頭の動き）→ 流す（テストと bisect）→ 決める（状態と書き出し）。状態は出口で 1 回だけ保存する
export async function once(o: TesterOptions, deps: Partial<TesterDeps> = {}): Promise<TesterReport> {
  const d = { ...DEPS, ...deps }
  const common = commonDir(o.main)
  const state = loadState(common)
  // integrated の始まり。main はこの回で進むので、始めの main で決める
  const from = git(o.main, "rev-parse", "refs/heads/main")
  const integratedAt = (tip: string) => {
    const since = state.reported && isAncestor(o.main, state.reported, tip) ? state.reported : from
    return tip ? entriesBetween(o.main, since, tip).filter(isRequest).map(sentOf) : []
  }
  const waited = await waitTip(o, d, state)
  // 先頭が動いて新しい頼みが入っていれば、テストの前に integrated だけを書き出す（チケットをテスト中へ）。テストは次の回
  const decided =
    waited.kind === "moved" && integratedAt(waited.tip).length > 0
      ? { kind: "integrated" as const, rest: {} }
      : await decide(o, d, state, waited)
  const tip = refOf(o.main, INTEGRATION_REF) ?? ""
  const integrated = integratedAt(tip)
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
    const due = state.red
      .filter(r => !r.stuck)
      .map(r => culpritOf(r, entries))
      .filter(c => overdue(c.deadline, d.now()))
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
    const known = new Set([...state.red.flatMap(r => r.failures), ...state.mainSide].map(knownKey))
    const fresh = new Map([...real].filter(([k]) => !known.has(k)))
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
  const still = (f: Failure) => !ran.has(f.step) || tested.real.has(knownKey(f))
  state.red = state.red.filter(r => r.failures.some(still))
  state.mainSide = state.mainSide.filter(still)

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
  for (const u of undecided) {
    state.mainSide.push(...u.failures)
    appendHistory(common, at, "-", tip, "undecided", `${u.why} ${u.failures.map(describe).join("、")}`)
  }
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
  state.mainSide = []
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

// 期限を過ぎた red を integration で戻す。戻せなければ red に stuck の印を付けて残す（戻し直さない。先頭で通るか main を進めたら消える）
async function revertDue(o: TesterOptions, d: TesterDeps, state: TesterState, due: Culprit[]): Promise<Decided> {
  const common = commonDir(o.main)
  const reverted: Reverted[] = []
  const stuck: Stuck[] = []
  for (const c of due) {
    const why = revertOne(o, c)
    if (typeof why !== "string") {
      reverted.push(why)
      appendHistory(common, d.now(), c.addressee?.branch ?? "-", c.merge, "reverted", short(why.revert))
      const gone = new Set([c.merge, ...(why.also ?? [])])
      state.red = state.red.filter(r => !gone.has(r.merge))
    } else {
      stuck.push({ ...c, to: MANAGER, why })
      appendHistory(common, d.now(), c.addressee?.branch ?? "-", c.merge, "stuck", why)
      state.red = state.red.map(r => (r.merge === c.merge ? { ...r, stuck: true } : r))
    }
  }
  if (o.push && reverted.length > 0) pushIntegration(o.main)
  return {
    kind: reverted.length > 0 ? "reverted" : "stuck",
    rest: {
      ...(reverted.length > 0 ? { reverted } : {}),
      ...(stuck.length > 0 ? { stuck } : {}),
    },
  }
}

// c を integration の先頭で戻す。戻せなければその理由
// c を integration の先頭で戻す。そのあとに同じチケットで入った頼み（直し）も、新しい方から一緒に戻す（土台の無い直しを残さない）。
// 戻せなければその理由
function revertOne(o: TesterOptions, c: Culprit): Reverted | string {
  for (let tries = 0; tries < 4; tries++) {
    const tip = refOf(o.main, INTEGRATION_REF) ?? ""
    const main = git(o.main, "rev-parse", "refs/heads/main")
    const entries = entriesBetween(o.main, main, tip)
    const at = entries.findIndex(e => e.sha === c.merge)
    const entry = entries[at]
    if (!entry) return "main と integration の先頭の間に無い"
    const undone = new Set(entries.map(e => e.reverts).filter((s): s is string => s !== undefined))
    const later = entries
      .slice(at + 1)
      .filter(e => isRequest(e) && !undone.has(e.sha) && sameTicket(entry.addressee, e.addressee))
    let head = tip
    for (const e of [...later.reverse(), entry]) {
      const r = revertOnto(o.main, head, e)
      if (r.kind === "conflict") return `戻すと衝突する（${short(e.sha)}: ${r.files.join("、")}）`
      head = r.sha
    }
    if (advance(o.main, head, tip))
      return {
        merge: c.merge,
        to: c.to,
        ...(c.addressee ? { addressee: c.addressee } : {}),
        revert: head,
        ...(later.length > 0 ? { also: later.map(e => e.sha) } : {}),
        failures: c.failures,
      }
  }
  return "integration が動き続けて戻せない"
}

// ---- 入口 ----

export const TESTER_USAGE =
  "bun scripts/tester.ts [--main <dir>] [--queue <dir>] [--port <ポート>] [--no-rebuild] [--no-push] [--poll <秒>]"

type Args = { main?: string; queue?: string; port?: string; rebuild: boolean; push: boolean; pollMs: number }

function parseArgs(argv: string[]): Args | undefined {
  let main: string | undefined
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
  return { main, queue, port, rebuild: rebuildOn, push, pollMs: poll * 1000 }
}

const optionsOf = (main: string, a: Args): TesterOptions => ({
  main,
  queue: a.queue ?? join(dirname(main), "matomezu-merge-queue"),
  addr: `127.0.0.1:${a.port ?? devPort(main)}`,
  logs: queueDir(commonDir(main)),
  rebuild: a.rebuild,
  push: a.push,
  pollMs: a.pollMs,
})

// repo の worktree のうち、main を checkout している物（git worktree list --porcelain から）
export function mainWorktree(repo: string): string | undefined {
  for (const block of git(repo, "worktree", "list", "--porcelain").split("\n\n")) {
    const lines = block.split("\n")
    if (lines.includes("branch refs/heads/main"))
      return lines.find(l => l.startsWith("worktree "))?.slice("worktree ".length)
  }
  return undefined
}

// テスターが進める main の worktree。given（--main）が無ければ repo の worktree から探す。決められなければ理由
export function mainOf(repo: string, given?: string): { main: string } | { why: string } {
  if (given === undefined) {
    const found = mainWorktree(repo)
    return found
      ? { main: found }
      : { why: "main を checkout している worktree が無い（--main で main の worktree を渡す）" }
  }
  const head = spawnSync("git", ["symbolic-ref", "-q", "HEAD"], { cwd: given, encoding: "utf8" })
  if (head.status === 0 && head.stdout.trim() === "refs/heads/main") return { main: given }
  return { why: `${given} は main を checkout していない（--main で main の worktree を渡す）` }
}

// main の worktree を決められなかった回の書き出し
export const unplacedReport = (repo: string, why: string, at: Date): TesterReport => ({
  kind: "main-side",
  at: at.toISOString(),
  integration: refOf(repo, INTEGRATION_REF) ?? "",
  main: refOf(repo, "refs/heads/main") ?? "",
  integrated: [],
  why,
})

function writeReport(common: string, r: TesterReport): void {
  mkdirSync(testerDir(common), { recursive: true })
  writeFileSync(join(testerDir(common), "last.json"), JSON.stringify(r, null, 2))
  console.log(JSON.stringify(r, null, 2))
}

if (import.meta.main) {
  // テストのロックを持って流すので、中で queue-lock.ts が流れてもロックを取らせない
  process.env.MERGE_QUEUE_LOCKED = "1"
  const a = parseArgs(process.argv.slice(2))
  if (!a) {
    console.error(TESTER_USAGE)
    process.exit(2)
  }
  const repo = dirname(import.meta.dir)
  const placed = mainOf(repo, a.main)
  if ("why" in placed) {
    writeReport(commonDir(repo), unplacedReport(repo, placed.why, new Date()))
    process.exit(1)
  }
  const r = await once(optionsOf(placed.main, a))
  writeReport(commonDir(placed.main), r)
  process.exit(r.kind === "passed" ? 0 : 1)
}
