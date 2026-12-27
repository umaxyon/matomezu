// テスター（tester.ts）の状態と期限と、落ちの見分け。状態は queueDir の tester/state.json に、動いた時刻の印は tester/alive に持つ。
// 取り込みの頼みの側（merge-request.ts・merge-runner.ts）も、今わかっている落ちとテスターが回っているかをここから読む
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { commonDir } from "./git-main"
import { type Addressee, type Entry, entriesBetween, INTEGRATION_REF, isRequest, NO_TICKET } from "./integration"
import { queueDir, STEPS, type Step, type Steps } from "./merge-queue"
import { type Queued, writeAtomic } from "./request-store"
import { type Failure, identify } from "./step-failures"

// 落としたと決めてから、直しが入らずに revert するまでの時間と、上に積まれる件数
export const DEADLINE_HOURS = 2
export const DEADLINE_STACK = 6
// 同じテストがこの回数揺れたら main_manager に回す
const FLAKY_AGAIN = 2
// 持ち主の居ない落ちの期限の時間（数は red と同じ DEADLINE_STACK）
export const OWNERLESS_HOURS = 1
// テスターが動いた時刻の印を書く間（ミリ秒）と、印がこの分より古ければ、テスターが回っていないとする
export const ALIVE_EVERY_MS = 30_000
export const ALIVE_MINUTES = 15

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

// ---- 落ちの見分け ----

type StepOf = { step: Step; rerunnable: boolean }

// 段の名前から、流す段
export function stepOf(name: string, steps: Steps = STEPS): StepOf | undefined {
  const light = steps.light.find(s => s.step === name)
  const step = light ?? (name === "go" ? steps.go : name === "e2e" ? steps.e2e : undefined)
  return step ? { step, rerunnable: step.rerun !== undefined } : undefined
}

// テストの見分け。流し直せる段（落ちたテストだけを流せる段）と、誤りをファイルで読める段（lint・typecheck）はテストか誤りごと、ほかは段ごと
export const keyOf = (f: Failure, stepRerun: boolean) =>
  f.title !== "" && (stepRerun || f.where !== "") ? identify(f) : f.step

// red の落ちを、先頭の結果（sortFailures の real）の見分けで引く。merge-request.ts の確かめも同じ見分けで数えない物を決める
export function knownKey(f: Failure): string {
  return keyOf(f, stepOf(f.step)?.rerunnable ?? false)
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

// ---- 期限 ----

// 同じチケットの頼みか（チケットの無い頼みは、どれとも同じでない）
export const sameTicket = (a: Addressee | undefined, b: Addressee | undefined) =>
  a !== undefined && b !== undefined && a.ticket !== NO_TICKET && a.ticket === b.ticket

// since から hours 時間たった時刻
const deadlineAt = (since: string, hours = DEADLINE_HOURS) =>
  new Date(Date.parse(since) + hours * 3600_000).toISOString()

// red の期限の時刻と、上に積まれた頼みの数。数えるのは別のチケットの頼みだけ（同じチケットの直しで期限を早めない）。
// ticket は落としたマージの宛先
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

// 持ち主の居ない落ち（main の側の落ちか、流しきれなかった段）が続く間、始まった時刻を持つ。無くなったら消す（期限の知らせもまた出せる）
export function trackOwnerless(state: TesterState, unrun: Unrun[], at: Date): void {
  if (state.mainSide.length === 0 && unrun.length === 0) {
    delete state.ownerless
    return
  }
  state.ownerless = { ...state.ownerless, since: state.ownerless?.since ?? at.toISOString(), unrun }
}

// ---- 状態と書き出し ----

export const testerDir = (common: string) => join(queueDir(common), "tester")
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

export function saveState(common: string, s: TesterState): void {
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
