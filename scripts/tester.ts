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
//   3. プロジェクト用語集が変わっていれば、integration に書き出しを積む（glossary-export.ts）。書き出しだけではテストを流さず、bisect の地点にもしない。
//      integration の先頭が前に流した先頭と同じなら、動くか期限が来るまで待つ。
//      red の直し（同じチケットの頼み）が列にある間も待つ
//   4. 先頭が動いて新しい頼みが入っていれば、テストの前に integrated だけを書き出して終わる（チケットをテスト中へ）。テストは次の回
//   5. テストのロック（queueLock）を持って、先頭で全部のテストを流す（merge-queue.ts の testAll。落ちたテストは 1 回流し直す）
//   6. 流し直しても落ちた物（本物）が無ければ、mainLock を持って main を先頭まで ff し、push と作り直しをして passed を書き出す。
//      テストの間に md だけの頼みで main が進んでいれば、先頭と合わせたコミットを integration につなぎ、そこまで進める（joinMain）。
//      ff できなければ main-side を書き出し、次の回に同じ先頭をまた流す。
//      流し直して通った物（揺れ）は数え、同じテストが FLAKY_AGAIN 回揺れたら flakyAgain に出す（main_manager に回す）
//   7. 本物の落ちのうち、前から知っている物（red と main の側の落ち）でない物は、main から先頭までの first-parent の並びを半分ずつで探し、
//      テストごとに、はじめて落ちたマージを決める（bisect）。決めたマージの宛先とテストを failed に書き出し、red に足す。
//      決められない物（main でも落ちる・決めた所で流し直すと通る）は undecided に書き出し、
//      main の側の落ちとして持つ。red と main の側の落ちは、その段が流れて通ったら消す
//   8. 流しきれなかった段（止められた・落ちたのに落ちたテストを読めない・テストの外の誤りで終わった・bun install が落ちた。先頭でも bisect の途中でも）は、落ちとして覚えず、
//      unrun に書き出す。main を進めず、RETRY_MINUTES 分おいて同じ先頭を流し直す
//   9. 持ち主の居ない落ち（main の側の落ちと、流しきれなかった段）は、続いた時間と main の先に積まれた頼みの数で、red と同じ期限を持つ。
//      期限を過ぎたら、待っている間でも overdue を 1 度だけ書き出す（main_manager に回す）
// lint と typecheck は誤りをファイルと誤りの文で見分け、ほかは落ちたテストをファイルと題で見分ける（keyOf。行は持たない）。
// 状態（前に流した先頭・red・main の側の落ち・揺れた数）は queueDir の tester/state.json に持つ。書き出しは tester/last.json にも残す。
// HISTORY には、red（赤くなった）・green（戻った）・main（main を進めた）・reverted・stuck・undecided・unrun・overdue・flaky を足す（赤い時間を測るため）
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, posix, resolve } from "node:path"
import {
  commonDir,
  fastForward,
  git,
  isAncestor,
  isDirty,
  mainWorktree,
  type Pushed,
  pushMain,
  short,
  withLock,
  withMainLock,
} from "./git-main"
import { exportGlossary } from "./glossary-export"
import {
  type Addressee,
  advance,
  CASES,
  type Entry,
  entriesBetween,
  INTEGRATION_REF,
  inMain,
  isRequest,
  joinMain,
  NO_TICKET,
  passedPoint,
  pushIntegration,
  refOf,
  revertOnto,
  tipToTest,
} from "./integration"
import { devPort, rebuild } from "./main-rebuild"
import { adoptEvery, inSlice, inTestsSlice, sliceReady, uncapped } from "./mem-cap"
import {
  appendHistory,
  ensureQueue,
  type Options,
  queueDir,
  queueLock,
  runFull,
  STEPS,
  type Step,
  type Steps,
  stepCmd,
  stoppedOf,
  testAll,
  UNREAD,
} from "./merge-queue"
import { type Queued, queued, writeAtomic } from "./request-store"
import { describe, type Failure, identify, type StepResult } from "./step-failures"

// 落としたと決めてから、直しが入らずに revert するまでの時間と、上に積まれる件数
export const DEADLINE_HOURS = 2
export const DEADLINE_STACK = 6
// 同じテストがこの回数揺れたら main_manager に回す
export const FLAKY_AGAIN = 2
// 持ち主の居ない落ちの期限の時間（数は red と同じ DEADLINE_STACK）
export const OWNERLESS_HOURS = 1
// テスターが動いた時刻の印を書く間（ミリ秒）と、印がこの分より古ければ、テスターが回っていないとする
const ALIVE_EVERY_MS = 30_000
export const ALIVE_MINUTES = 15
// 流しきれなかった先頭を流し直すまでの分
export const RETRY_MINUTES = 10
// テスターが main の worktree で動かすスクリプト（entry から import で辿れる物。リポジトリの根からの相対）。read はファイルの中身（無ければ undefined）。
// main と integration の間でこれが変わっていれば、overdue に出す（直しは main に入るまで効かない）
export function testerScripts(read: (file: string) => string | undefined, entry = "scripts/tester.ts"): string[] {
  const seen = new Set<string>()
  const walk = (file: string) => {
    if (seen.has(file)) return
    const text = read(file)
    if (text === undefined) return
    seen.add(file)
    for (const m of text.matchAll(/from "(\.{1,2}\/[^"]+)"/g)) {
      const to = posix.join(posix.dirname(file), m[1] ?? "")
      walk(to.endsWith(".ts") ? to : `${to}.ts`)
    }
  }
  walk(entry)
  return [...seen].sort()
}
// 宛先の無い落ち（チケットの無い頼み・頼みでないコミット）を送る先
export const MANAGER = "main_manager"

// 落としたと決めたマージ。keys は落ちたテスト（keyOf）
// stuck は期限を過ぎたが戻せなかった物（main_manager の手当てを待ち、戻し直さない）
export type Red = { merge: string; failures: Failure[]; decidedAt: string; logs: string; stuck?: true }
export type TesterState = {
  // 前に全部を流した integration の先頭
  tested?: string
  // integrated を書き出し終えた先頭
  reported?: string
  red: Red[]
  // 落としたマージを決められなかった落ち（main でも落ちる・流し直すと通った）。main の側の落ちとして持ち、先頭で通ったら消す
  mainSide: Failure[]
  // integration が赤くなった時刻（main を進めた回に HISTORY の green を足して消す）
  redSince?: string
  // 揺れたテスト（keyOf）ごとの、まだ回していない数
  flaky: Record<string, number>
  // 持ち主の居ない落ち（main の側の落ちか、流しきれなかった段）が続いている。since は始まった時刻、unrun は終わりの回で流しきれなかった段、
  // told は期限の知らせ（overdue）を出した印
  ownerless?: { since: string; unrun: Unrun[]; told?: true }
  // 流しきれなかった先頭と、流し直す時刻
  retry?: { tip: string; at: string }
  // プロジェクト用語集を書き出せない理由（書き出せるか、違いが無くなったら消す）。told は unexported を書き出した印
  unexported?: { why: string; told?: true }
  // メモリの上限を掛けられない（掛けられたら消す）。told は uncapped を書き出した印
  uncapped?: { why: string; told?: true }
}

// 流しきれなかった段（step）と理由とログ
export type Unrun = { step: string; why: string; log: string }

// 送る先の付いた頼み。to は送るワークルーム（チケットの無い頼みは main_manager）
export type Sent = { merge: string; to: string; addressee?: Addressee }
export type Culprit = Sent & { failures: Failure[]; logs: string; deadline: { at: string; stacked: number; k: number } }
// revert は戻したコミット（also があれば、その最後）。also は一緒に戻した、同じチケットのあとの頼み（新しい順）
export type Reverted = Sent & { revert: string; also?: string[]; failures: Failure[] }
export type Undecided = { why: string; failures: Failure[]; logs: string }
export type Stuck = Culprit & { why: string }

export type TesterKind =
  | "integrated"
  | "passed"
  | "failed"
  | "reverted"
  | "stuck"
  | "undecided"
  | "unrun"
  | "overdue"
  | "main-side"

// 持ち主の居ない落ちが期限を過ぎた知らせ。testerScripts は main と integration の間で変わったテスターのスクリプト
export type Overdue = {
  since: string
  deadline: { at: string; stacked: number; k: number }
  mainSide: Failure[]
  unrun: Unrun[]
  testerScripts?: string[]
}

// 1 回の区切りの書き出し。テスターの AI が読む
export type TesterReport = {
  kind: TesterKind
  at: string
  integration: string
  main: string
  // 前の書き出しのあとに integration に入った頼み（チケットをテスト中へ）
  integrated: Sent[]
  // この回で main に入った頼み（先に main に置いた頼みは、入れたときの結果で知らせているので載らない）
  entered?: Sent[]
  // 新しく落としたと決めたマージ（担当に直しを頼む）
  culprits?: Culprit[]
  // 前から落ちていて、まだ直っていないマージ
  red?: Culprit[]
  // 期限を過ぎて戻したマージ（チケットを作業中へ戻す）
  reverted?: Reverted[]
  // 期限を過ぎたが戻せなかったマージ（main_manager に回す。戻せないと決めた回に 1 度だけ出す）
  stuck?: Stuck[]
  // 落としたマージを決められなかった落ち（main_manager に回す。決められなかった回に 1 度だけ出す）
  undecided?: Undecided[]
  // 流しきれなかった段（main_manager に回す。前の回と同じ段と理由なら出さない。続けば期限で overdue が出る）
  unrun?: Unrun[]
  // main の側の落ち（前の回から持っていて、まだ通っていない物）
  mainSide?: Failure[]
  // 持ち主の居ない落ちが期限を過ぎた（main_manager に回す。過ぎた回に 1 度だけ出す）
  overdue?: Overdue
  // 流し直して通った物と、同じテストが FLAKY_AGAIN 回揺れた物（main_manager に回す）
  flaky?: Failure[]
  flakyAgain?: Failure[]
  // main に入った物が指摘改善事例を変えた（main_manager に知らせる）
  cases?: boolean
  // プロジェクト用語集を書き出せなかった理由（main_manager に回す。続く間は 1 度だけ出す）
  unexported?: string
  // メモリの上限を掛けられず、上限なしで流す理由と直すコマンド（main_manager に回す。続く間は 1 度だけ出す）
  uncapped?: string
  pushed?: Pushed
  rebuilt?: string[]
  // main-side の理由
  why?: string
}

// テストの見分け。流し直せる段（落ちたテストだけを流せる段）と、誤りをファイルで読める段（lint・typecheck）はテストか誤りごと、ほかは段ごと
export const keyOf = (f: Failure, stepRerun: boolean) =>
  f.title !== "" && (stepRerun || f.where !== "") ? identify(f) : f.step

export const sentOf = (e: Entry): Sent => ({
  merge: e.sha,
  to: e.addressee && e.addressee.ticket !== NO_TICKET && !e.reverts ? e.addressee.workroom : MANAGER,
  ...(e.addressee ? { addressee: e.addressee } : {}),
})

// ---- 半分ずつで探す ----

// point でテスト keys を流し、落ちた物を返す。流しきれなければ（止められた・読めない・bun install が落ちた）その理由
export type Probe = (
  point: string,
  keys: string[],
) => Promise<Set<string> | { unrun: string; step: string; log: string }>

// unrun は、流しきれずに決められなかった物（落ちとして覚えない）
export type Bisected = {
  culprits: Map<string, string[]>
  undecided: { keys: string[]; why: string }[]
  unrun: (Unrun & { keys: string[] })[]
}

// points は main（base）のあとの first-parent の並び（古い順。最後が先頭で、keys はそこで落ちた）。
// base では keys が通ったとする（前に全部が通った地点）。テストごとに、はじめて落ちた point を決める。
// 決めた point でもう一度流し（通れば揺れの疑い）、はじめの point なら base でも流す（落ちれば main でも落ちる）
export async function bisect(base: string, points: string[], keys: string[], probe: Probe): Promise<Bisected> {
  const found = new Map<number, string[]>()
  const undecided: Bisected["undecided"] = []
  const unrun: Bisected["unrun"] = []
  const search = async (lo: number, hi: number, ks: string[]): Promise<void> => {
    if (ks.length === 0) return
    if (hi - lo === 1) {
      found.set(hi, [...(found.get(hi) ?? []), ...ks])
      return
    }
    const mid = Math.floor((lo + hi) / 2)
    const r = await probe(points[mid] ?? "", ks)
    if (!(r instanceof Set)) {
      unrun.push({ keys: ks, step: r.step, why: r.unrun, log: r.log })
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
    if (!(again instanceof Set)) {
      unrun.push({ keys: ks, step: again.step, why: again.unrun, log: again.log })
      continue
    }
    const passed = ks.filter(k => !again.has(k))
    if (passed.length > 0) undecided.push({ keys: passed, why: `${short(point)} で流し直すと通った（揺れの疑い）` })
    let still = ks.filter(k => again.has(k))
    if (i === 0 && still.length > 0) {
      const atBase = await probe(base, still)
      if (!(atBase instanceof Set)) {
        unrun.push({ keys: still, step: atBase.step, why: atBase.unrun, log: atBase.log })
        continue
      }
      const onMain = still.filter(k => atBase.has(k))
      if (onMain.length > 0) undecided.push({ keys: onMain, why: "main でも落ちる（main の側か環境）" })
      still = still.filter(k => !onMain.includes(k))
    }
    if (still.length > 0) culprits.set(point, still)
  }
  return { culprits, undecided, unrun }
}

// ---- 期限 ----

// 同じチケットの頼みか（チケットの無い頼みは、どれとも同じでない）
export const sameTicket = (a: Addressee | undefined, b: Addressee | undefined) =>
  a !== undefined && b !== undefined && a.ticket !== NO_TICKET && a.ticket === b.ticket

// red の期限の時刻と、上に積まれた頼みの数。数えるのは別のチケットの頼みだけ（同じチケットの直しで期限を早めない）。
// ticket は落としたマージの宛先
// since から hours 時間たった時刻
const deadlineAt = (since: string, hours = DEADLINE_HOURS) =>
  new Date(Date.parse(since) + hours * 3600_000).toISOString()

export function deadlineOf(r: Red, above: Entry[], ticket?: Addressee): { at: string; stacked: number; k: number } {
  return {
    at: deadlineAt(r.decidedAt),
    stacked: above.filter(e => isRequest(e) && !sameTicket(ticket, e.addressee)).length,
    k: DEADLINE_STACK,
  }
}

export const overdue = (d: { at: string; stacked: number; k: number }, now: Date) =>
  now.getTime() >= Date.parse(d.at) || d.stacked >= d.k

// 持ち主の居ない落ちの期限。OWNERLESS_HOURS 時間か、main の先に積まれた頼みが red と同じ数（entries は main から先頭まで）
export const ownerlessDeadline = (since: string, entries: Entry[]) => ({
  at: deadlineAt(since, OWNERLESS_HOURS),
  stacked: entries.filter(isRequest).length,
  k: DEADLINE_STACK,
})

// ---- 状態と書き出し ----

const testerDir = (common: string) => join(queueDir(common), "tester")
const stateFile = (common: string) => join(testerDir(common), "state.json")
// テスターが動いた時刻の印。tester.ts が動いている間、ALIVE_EVERY_MS ごとに書く
const aliveFile = (common: string) => join(testerDir(common), "alive")

export function beatAlive(common: string, now = new Date()): void {
  mkdirSync(testerDir(common), { recursive: true })
  writeFileSync(aliveFile(common), now.toISOString())
}

// テスターが回っていなければ、最後に動いた時刻（印が無ければ「無い」）。回っていれば undefined。merge-request.ts が並べたあとに見る
export function testerStopped(common: string, now: Date): string | undefined {
  const f = aliveFile(common)
  if (!existsSync(f)) return "無い"
  const at = readFileSync(f, "utf8").trim()
  return now.getTime() - Date.parse(at) > ALIVE_MINUTES * 60_000 ? at : undefined
}

// 1 回を 1 本ずつにするロック（手で流す回と、テスターの AI の回が重ならないように）
export const testerLock = (common: string) => join(common, "merge-queue-tester.lock")

export function loadState(common: string): TesterState {
  const f = stateFile(common)
  if (!existsSync(f)) return { red: [], mainSide: [], flaky: {} }
  return { red: [], mainSide: [], flaky: {}, ...(JSON.parse(readFileSync(f, "utf8")) as Partial<TesterState>) }
}

function saveState(common: string, s: TesterState): void {
  writeAtomic(stateFile(common), s)
}

// 今わかっている落ちたテスト（red と main の側の落ち）。merge-request.ts の確かめが数えない
export const knownFailures = (common: string): Failure[] => {
  const s = loadState(common)
  return [...s.red.flatMap(r => r.failures), ...s.mainSide]
}

// 落としたと決めた頼み（red）の直しか（同じチケットの頼み）を見分ける物。片付け役が先に入れ、テスターが待つ。
// dir は main と integration の見える worktree
export function fixOfRed(dir: string, state = loadState(commonDir(dir))): (r: Queued) => boolean {
  if (state.red.length === 0) return () => false
  const reds = new Set(state.red.map(r => r.merge))
  const broken = entriesBetween(dir, "refs/heads/main", INTEGRATION_REF).filter(e => reds.has(e.sha))
  return r => broken.some(e => sameTicket(e.addressee, r.addressee))
}

// ---- 流す ----

type StepOf = { step: Step; rerunnable: boolean }

// 段の名前から、流す段
function stepOf(name: string, steps: Steps = STEPS): StepOf | undefined {
  const light = steps.light.find(s => s.step === name)
  const step = light ?? (name === "go" ? steps.go : name === "e2e" ? steps.e2e : undefined)
  return step ? { step, rerunnable: step.rerun !== undefined } : undefined
}

// テストを流す worktree の point で、落ちたテストだけを流す Probe。failures は先頭で落ちた物（keyOf で引く）
// steps は流す段（テストは作り物を渡す）
export function probeIn(queue: string, logs: string, failures: Map<string, Failure>, steps: Steps = STEPS): Probe {
  return async (point, keys) => {
    const dir = join(logs, "bisect", short(point))
    mkdirSync(dir, { recursive: true })
    git(queue, "checkout", "-q", "-f", "--detach", point)
    const failed = new Set<string>()
    const installLog = join(dir, "install.log")
    if ((await runFull(steps.install, queue, installLog)).code !== 0)
      return { unrun: "bun install が落ちた", step: "install", log: installLog }
    const byStep = new Map<string, string[]>()
    for (const k of keys) {
      const f = failures.get(k)
      if (f) byStep.set(f.step, [...(byStep.get(f.step) ?? []), k])
    }
    for (const [name, ks] of byStep) {
      const s = stepOf(name, steps)
      if (!s) {
        for (const k of ks) failed.add(k)
        continue
      }
      const fs = ks.map(k => failures.get(k)).filter((f): f is Failure => f !== undefined)
      // どれも、どのファイルのどのテストか分かれば、それだけを流す
      const named = fs.every(f => f.where !== "" && f.title !== "" && f.title !== UNREAD)
      const cmds = (named ? s.step.rerunAt?.(fs, queue) : undefined) ?? [s.step.cmd]
      const env = s.step.env?.(dir) ?? {}
      for (const [i, cmd] of cmds.entries()) {
        const log = join(dir, `${name}.${i}.log`)
        const ran = await runFull(stepCmd(s.step, cmd), queue, log, env)
        if (ran.code === 0) continue
        const out = readFileSync(log, "utf8")
        const why = stoppedOf(ran, out)
        if (why !== undefined) return { unrun: why, step: name, log }
        // 段の落ち（読めない落ち）は、段が落ちれば落ち
        const unread = ks.filter(k => failures.get(k)?.title === UNREAD)
        for (const k of unread) failed.add(k)
        const tests = ks.filter(k => !unread.includes(k))
        if (tests.length === 0) continue
        const read = s.step.failures(out, dir, queue)
        // テストごとの鍵なのに、どのテストか読めなければ、落ちとせずに流しきれなかったとする（無実の頼みを落としたと決めない）
        if (read.length === 0) return { unrun: "落ちたが、落ちたテストを読めない", step: name, log }
        const seen = new Set(read.map(f => keyOf(f, s.rerunnable)))
        for (const k of tests.filter(k => seen.has(k))) failed.add(k)
        // 落ちに無いテストは通った（か、この地点に無い）とするが、テストの外の誤りで流れていないかもしれなければ、通ったとも落ちたともしない
        const whole = s.step.complete?.(out, dir, read) ?? true
        const cut = s.step.cut?.(out) ?? []
        const unsure = tests.some(k => {
          const f = failures.get(k)
          if (!f || seen.has(k) || f.where === "" || f.title === "") return false
          return !whole || cut.includes(f.where)
        })
        if (unsure)
          return { unrun: "テストの外の誤りで終わり、落ちたテストが流れたかを確かめられない", step: name, log }
      }
    }
    return failed
  }
}

export type TesterOptions = Pick<Options, "main" | "queue" | "addr" | "logs" | "rebuild" | "push"> & { pollMs: number }

// 流し直しても落ちた物（本物）と、流し直して通った物（揺れ）と、流しきれなかった段
export function sortFailures(results: StepResult[]): { real: Map<string, Failure>; flaky: Failure[]; unrun: Unrun[] } {
  const real = new Map<string, Failure>()
  const flaky: Failure[] = []
  const unrun: Unrun[] = []
  for (const r of results) {
    if (r.ok) continue
    if (r.unrun !== undefined) {
      unrun.push({ step: r.step, why: r.unrun, log: r.log })
      continue
    }
    // 落ちたのに落ちた物も理由も無い結果は、流しきれなかったとする（通ったとして main を進めない）
    if (r.failures.length === 0) {
      unrun.push({ step: r.step, why: "落ちたが、落ちたテストを読めない", log: r.log })
      continue
    }
    const rerunnable = stepOf(r.step)?.rerunnable ?? false
    if (r.rerun === "passed") {
      flaky.push(...r.failures)
      continue
    }
    for (const f of r.failures) real.set(keyOf(f, rerunnable), f)
  }
  return { real, flaky, unrun }
}

// 揺れを数え、FLAKY_AGAIN 回になった物を返す（数は 0 に戻す）
export function countFlaky(s: TesterState, flaky: Failure[]): Failure[] {
  const again: Failure[] = []
  for (const f of flaky) {
    const k = knownKey(f)
    const n = (s.flaky[k] ?? 0) + 1
    if (n >= FLAKY_AGAIN) {
      again.push(f)
      delete s.flaky[k]
    } else s.flaky[k] = n
  }
  return again
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// once に差し込む物。テストは作り物を渡す（既定は時計・全部のテスト・テストを流す worktree の probeIn・mem-cap.ts の uncapped）
export type TesterDeps = {
  now: () => Date
  sleep: (ms: number) => Promise<void>
  test: (queue: string, logs: string) => Promise<StepResult[]>
  probeOf: (queue: string, logs: string, failures: Map<string, Failure>) => Probe
  // テストの枠の上限を掛けられないとき、その理由と直すコマンド
  uncapped: () => string | undefined
}
const DEPS: TesterDeps = {
  now: () => new Date(),
  sleep: async ms => {
    await sleep(ms)
  },
  test: testAll,
  probeOf: probeIn,
  uncapped: () => uncapped("tests"),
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

// 1 回の区切りを流して書き出しを返す。待つ（期限か先頭の動き）→ 流す（テストと bisect）→ 決める（状態と書き出し）。状態は出口で 1 回だけ保存する。
// 1 回は testerLock を持って流す（ほかの回が動いていれば、終わるまで待つ）
export async function once(o: TesterOptions, deps: Partial<TesterDeps> = {}): Promise<TesterReport> {
  const d = { ...DEPS, ...deps }
  return withLock(testerLock(commonDir(o.main)), () => onceLocked(o, d))
}

// 続いている困り事 t の理由を、まだ書き出していなければ返し、書き出した印を付ける
function untold(t: { why: string; told?: true } | undefined): string | undefined {
  if (!t || t.told) return undefined
  t.told = true
  return t.why
}

async function onceLocked(o: TesterOptions, d: TesterDeps): Promise<TesterReport> {
  const common = commonDir(o.main)
  const state = loadState(common)
  // integrated の始まり。main はこの回で進むので、始めの main で決める
  const from = git(o.main, "rev-parse", "refs/heads/main")
  const integratedAt = (tip: string) => {
    // テストする先頭は、書き出し終えた先頭の下のことがある（上に用語集の書き出しが積まれたとき）。そのときは新しい頼みは無い
    const told = state.reported
    const since = told && (isAncestor(o.main, told, tip) || isAncestor(o.main, tip, told)) ? told : from
    return tip ? entriesBetween(o.main, since, tip).filter(isRequest).map(sentOf) : []
  }
  const waited = await waitTip(o, d, state)
  const why = d.uncapped()
  if (why === undefined) delete state.uncapped
  else state.uncapped ??= { why }
  // 先頭が動いて新しい頼みが入っていれば、テストの前に integrated だけを書き出す（チケットをテスト中へ）。テストは次の回
  const decided =
    waited.kind === "moved" && integratedAt(waited.tip).length > 0
      ? { kind: "integrated" as const, rest: {} }
      : await decide(o, d, state, waited)
  const tip = refOf(o.main, INTEGRATION_REF) ?? ""
  const integrated = integratedAt(tip)
  state.reported = tip || state.reported
  const unexported = untold(state.unexported)
  const uncapped = untold(state.uncapped)
  saveState(common, state)
  return {
    kind: decided.kind,
    at: d.now().toISOString(),
    integration: tip,
    main: git(o.main, "rev-parse", "refs/heads/main"),
    integrated,
    ...(unexported !== undefined ? { unexported } : {}),
    ...(uncapped !== undefined ? { uncapped } : {}),
    ...(state.mainSide.length > 0 && decided.kind !== "passed" ? { mainSide: state.mainSide } : {}),
    ...decided.rest,
  }
}

type Decided = { kind: TesterKind; rest: Partial<TesterReport> }
type Waited =
  | { kind: "stop"; why: string }
  | { kind: "due"; due: Culprit[] }
  | { kind: "overdue"; overdue: Overdue }
  | { kind: "moved"; tip: string }

// 期限を過ぎた red か、期限を過ぎた持ち主の居ない落ちが出るか、先頭が前に流した先頭から動く（red の直しが並んでいれば、それが列から無くなる）まで待つ。
// 流しきれなかった先頭は、流し直す時刻が来るまで待つ
async function waitTip(o: TesterOptions, d: TesterDeps, state: TesterState): Promise<Waited> {
  for (;;) {
    try {
      exportGlossary(o.main, o.push)
      delete state.unexported
    } catch (e) {
      state.unexported ??= { why: e instanceof Error ? e.message : String(e) }
    }
    // main を先に読む（あとに読むと、間に md だけの頼みで両方が進んだとき、main が古い integration の外に見える）
    const main = git(o.main, "rev-parse", "refs/heads/main")
    const head = refOf(o.main, INTEGRATION_REF)
    if (!head) return { kind: "stop", why: "integration が無い（merge-request.ts が初めの頼みで作る）" }
    if (!isAncestor(o.main, main, head))
      return { kind: "stop", why: "main が integration の祖先でない（main が integration の外で動いた）" }
    const tip = tipToTest(o.main, main, head)
    const entries = entriesBetween(o.main, main, tip)
    const now = d.now()
    const due = state.red
      .filter(r => !r.stuck)
      .map(r => culpritOf(r, entries))
      .filter(c => overdue(c.deadline, now))
    if (due.length > 0) return { kind: "due", due }
    const owned = state.ownerless
    if (owned && !owned.told) {
      const deadline = ownerlessDeadline(owned.since, entries)
      if (overdue(deadline, now)) {
        const changed = git(o.main, "diff", "--name-only", main, tip).split("\n")
        // integration の先頭の tester.ts から辿る（直しで足したスクリプトも入る）
        const atTip = (file: string) => {
          const r = spawnSync("git", ["show", `${tip}:${file}`], { cwd: o.main, encoding: "utf8" })
          return r.status === 0 ? r.stdout : undefined
        }
        const scripts = testerScripts(atTip).filter(f => changed.includes(f))
        return {
          kind: "overdue",
          overdue: {
            since: owned.since,
            deadline,
            mainSide: state.mainSide,
            unrun: owned.unrun,
            ...(scripts.length > 0 ? { testerScripts: scripts } : {}),
          },
        }
      }
    }
    const waiting = state.retry?.tip === tip && now.getTime() < Date.parse(state.retry.at)
    // red の直しが並んでいれば、入るか断られるまで待つ（入る前の先頭は落ちると分かっている。待つ間も上で期限を見る）
    const fixQueued = queued(commonDir(o.main)).some(fixOfRed(o.main, state))
    if (tip !== state.tested && !waiting && !fixQueued) return { kind: "moved", tip }
    await d.sleep(o.pollMs)
  }
}

async function decide(o: TesterOptions, d: TesterDeps, state: TesterState, w: Waited): Promise<Decided> {
  if (w.kind === "stop") return { kind: "main-side", rest: { why: w.why } }
  if (w.kind === "due") return revertDue(o, d, state, w.due)
  if (w.kind === "overdue") {
    if (state.ownerless) state.ownerless.told = true
    appendHistory(commonDir(o.main), d.now(), "-", "-", "overdue", `${w.overdue.since} から`)
    return { kind: "overdue", rest: { overdue: w.overdue } }
  }
  const common = commonDir(o.main)
  const tip = w.tip
  const base = git(o.main, "rev-parse", "refs/heads/main")
  const logs = join(o.logs, short(tip))
  ensureQueue(o.main, o.queue)
  const tested = await withLock(queueLock(common), async () => {
    git(o.queue, "checkout", "-q", "-f", "--detach", tip)
    const results = await d.test(o.queue, logs)
    const { real, flaky, unrun } = sortFailures(results)
    const known = new Set([...state.red.flatMap(r => r.failures), ...state.mainSide].map(knownKey))
    const fresh = new Map([...real].filter(([k]) => !known.has(k)))
    const bisected =
      fresh.size > 0
        ? await bisect(
            passedPoint(o.main, base, tip),
            entriesBetween(o.main, base, tip)
              .filter(e => !e.exported && !e.link)
              .map(e => e.sha),
            [...fresh.keys()],
            d.probeOf(o.queue, logs, fresh),
          )
        : undefined
    return { results, real, flaky, unrun, fresh, bisected }
  })
  const at = d.now()
  const flakyAgain = countFlaky(state, tested.flaky)
  const flakyPart = {
    ...(tested.flaky.length > 0 ? { flaky: tested.flaky } : {}),
    ...(flakyAgain.length > 0 ? { flakyAgain } : {}),
  }
  for (const f of tested.flaky) appendHistory(common, at, "-", tip, "flaky", describe(f))

  // 直った red を外す。落ちの段が今回流れて通ったときだけ（軽い段や go が落ちて流れなかった段・流しきれなかった段の red は残す）
  const ran = new Set(tested.results.filter(r => r.unrun === undefined).map(r => r.step))
  const still = (f: Failure) => !ran.has(f.step) || tested.real.has(knownKey(f))
  // 残る落ちは、この先頭で落ちた物に替える（行がずれていれば、報告に今の行を出す）
  const current = (f: Failure) => tested.real.get(knownKey(f)) ?? f
  state.red = state.red.filter(r => r.failures.some(still)).map(r => ({ ...r, failures: r.failures.map(current) }))
  state.mainSide = state.mainSide.filter(still).map(current)

  // 流しきれなかった段（先頭と bisect の途中）。落ちとして覚えず、main を進めず、時刻をおいて同じ先頭を流し直す
  const unrun: Unrun[] = [...tested.unrun, ...(tested.bisected?.unrun ?? []).map(({ keys: _, ...u }) => u)]
  for (const u of unrun) appendHistory(common, at, "-", tip, "unrun", `${u.step}: ${u.why}`)
  if (unrun.length > 0) state.retry = { tip, at: new Date(at.getTime() + RETRY_MINUTES * 60_000).toISOString() }
  else delete state.retry
  const sameAs = (a: Unrun[], b: Unrun[]) =>
    a.map(u => `${u.step}\t${u.why}`).join("\n") === b.map(u => `${u.step}\t${u.why}`).join("\n")
  const unrunPart = unrun.length > 0 && !sameAs(unrun, state.ownerless?.unrun ?? []) ? { unrun } : {}

  if (tested.real.size === 0 && unrun.length === 0) {
    const passed = await pass(o, state, base, tip, at)
    return { kind: passed.kind, rest: { ...passed.rest, ...flakyPart } }
  }
  if (unrun.length === 0) state.tested = tip
  if (tested.real.size > 0) state.redSince ??= at.toISOString()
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
  trackOwnerless(state, unrun, at)
  const red = state.red.filter(r => !added.includes(r)).map(r => culpritOf(r, entries))
  return {
    kind: culprits.length > 0 ? "failed" : undecided.length > 0 ? "undecided" : unrun.length > 0 ? "unrun" : "failed",
    rest: {
      ...(culprits.length > 0 ? { culprits } : {}),
      ...(red.length > 0 ? { red } : {}),
      ...(undecided.length > 0 ? { undecided } : {}),
      ...unrunPart,
      ...flakyPart,
    },
  }
}

// 持ち主の居ない落ち（main の側の落ちか、流しきれなかった段）が続く間、始まった時刻を持つ。無くなったら消す（期限の知らせもまた出せる）
export function trackOwnerless(state: TesterState, unrun: Unrun[], at: Date): void {
  if (state.mainSide.length === 0 && unrun.length === 0) {
    delete state.ownerless
    return
  }
  state.ownerless = { ...state.ownerless, since: state.ownerless?.since ?? at.toISOString(), unrun }
}

// red の落ちを、先頭の結果（sortFailures の real）の見分けで引く。merge-request.ts の確かめも同じ見分けで数えない物を決める
export function knownKey(f: Failure): string {
  return keyOf(f, stepOf(f.step)?.rerunnable ?? false)
}

// main を先頭まで ff し、push と作り直しをする。テストの間に main が先に進んでいれば、通した地点と合わせた物まで進める。ff できなければ tested を進めず、次の回にまた流す
async function pass(o: TesterOptions, state: TesterState, base: string, tip: string, at: Date): Promise<Decided> {
  const common = commonDir(o.main)
  const since = passedPoint(o.main, base, tip)
  const done = await withMainLock(common, async () => {
    // テストの間に、先に main に置いた頼み（merge-request.ts）で main が進んでいれば、今の main から進める
    const now = git(o.main, "rev-parse", "refs/heads/main")
    const direct = isAncestor(o.main, base, now) && isAncestor(o.main, now, refOf(o.main, INTEGRATION_REF) ?? "")
    const from = direct ? now : base
    // もう main にある頼みは、入れたときに知らせている
    const entered = entriesBetween(o.main, base, tip)
      .filter(e => isRequest(e) && !inMain(o.main, from, e))
      .map(sentOf)
    let to = tip
    if (!isAncestor(o.main, from, tip)) {
      if (isDirty(o.main)) return { ff: "dirty" as const }
      const joined = joinMain(o.main, from, tip)
      if ("why" in joined) return { ff: "failed" as const, why: joined.why }
      if (o.push) pushIntegration(o.main)
      to = joined.sha
    }
    const ff = fastForward(o.main, from, to)
    if (ff !== "done") return { ff }
    const pushed = o.push ? pushMain(o.main) : undefined
    const rebuilt = o.rebuild ? await rebuild(o, from, to) : []
    return { ff, entered, pushed, rebuilt }
  })
  if (done.ff !== "done")
    return {
      kind: "main-side",
      rest: {
        why:
          done.why ??
          {
            moved: "main がテストの間に動いた",
            dirty: "main の worktree の追跡するファイルに未コミットがある",
            failed: "main を fast-forward できなかった",
          }[done.ff],
      },
    }
  state.tested = tip
  state.red = []
  state.mainSide = []
  delete state.ownerless
  delete state.retry
  if (state.redSince) appendHistory(common, at, "-", tip, "green", `${state.redSince} から`)
  delete state.redSince
  const entered = done.entered ?? []
  appendHistory(common, at, "-", tip, "main", `${entered.length} 件`)
  // 先に main に置いた頼みの分も、全部のテストを通したこの回で数える
  const cases = git(o.main, "diff", "--name-only", since, tip).split("\n").includes(CASES)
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

// テストの枠で起こし直したテスターに付ける印（起こし直しを繰り返さない）
export const IN_TESTS = "MATOMEZU_TESTER_IN_TESTS"

// テストの枠で起こし直すコマンド。起こし直さないなら undefined（印がある・もう枠の中・枠を使えない所）。
// どう起動されても、テストと bisect と bun install と作り直しをテストの枠で流すため（セッションの枠で流すと、その上限で止められる）
// ready はテストの枠を使えるか（mem-cap.ts の sliceReady。要るときだけ聞く）
export function relaunchCmd(
  self: string[],
  o: { marked: boolean; inTests: boolean; ready: () => boolean },
): string[] | undefined {
  if (o.marked || o.inTests || !o.ready()) return undefined
  return inSlice(self, "tests", true)
}

function writeReport(common: string, r: TesterReport): void {
  mkdirSync(testerDir(common), { recursive: true })
  writeFileSync(join(testerDir(common), "last.json"), JSON.stringify(r, null, 2))
  console.log(JSON.stringify(r, null, 2))
}

if (import.meta.main) {
  const relaunch = relaunchCmd([process.execPath, ...process.argv.slice(1)], {
    marked: process.env[IN_TESTS] === "1",
    inTests: inTestsSlice(),
    ready: () => sliceReady("tests"),
  })
  if (relaunch) {
    const [bin = "", ...args] = relaunch
    const child = spawn(bin, args, { stdio: "inherit", env: { ...process.env, [IN_TESTS]: "1" } })
    // こちらだけが止められても、起こし直した子（testerLock を持つ）を残さない
    for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(sig, () => child.kill(sig))
    const code = await new Promise<number>(res => child.on("close", (c, sig) => res(c ?? (sig ? 1 : 0))))
    process.exit(code)
  }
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
  // codex にはセッションを枠へ移すフックが無いので、流している間 30 秒ごとに拾う（scripts/mem-cap.ts）
  adoptEvery(30_000)
  const beat = () => beatAlive(commonDir(placed.main))
  beat()
  setInterval(beat, ALIVE_EVERY_MS)
  const r = await once(optionsOf(placed.main, a))
  writeReport(commonDir(placed.main), r)
  process.exit(r.kind === "passed" ? 0 : 1)
}
