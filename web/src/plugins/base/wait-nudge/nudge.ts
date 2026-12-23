// 待ち催促の判定: 送る郵便の中身（workroomWaitNudgeFrom）と、AI待機対象に全部答えた郵便（waitNudgesAnsweredFrom）。待ちの様子は stall の物を読む
import type { CoreCatalog } from "../../../core/core-catalog"
import { type RecordSource, readerOf } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { mailsInOrder } from "../mail/mail"
import { MAIL } from "../mail/subject"
import { workTitleOf } from "../participant/activity"
import { workroomIn } from "../participant/workroom"
import { msOf, type StallFacts, stallReadsOf, type UserWait, userWaitsIn, waitStateIn } from "../stall/stall"
import { WAIT_NUDGE_MAIL, type WaitNudgeMailProps, waitNudgeMailOf } from "./mail"

// 利用者を待ったまま、最後に呼ばれてから待ち催促するまでの長さ（ミリ秒）
const WAIT_NUDGE_AFTER_MS = 60 * 60_000

// 読み口 source から、時点 nowMs のワークルーム workroom に送る待ち催促の郵便の中身（送らなければ undefined。facts は常駐だけが知る様子）。
// 送るのは、ワークルームの参加者が作業中で利用者の答えを待ち（待たせている物は除く）、最後に呼ばれてから決まった長さが過ぎ、まだ催促していない AI待機対象があるとき。
// 参加者が生きているかは問わない（郵便・バインダ・AI 間メッセージの AI待機対象は、AI が生きていなくても利用者を待つ）。ツールの許可と自動判定の断りは常駐の覚えだけにあるので、生きているときだけ数える。
// 催促した AI待機対象の鍵はワークルームのレコードの nudgedWaits に覚える（送るアクションが書く）
export function workroomWaitNudgeFrom(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
  facts: StallFacts,
  nowMs: number,
): WaitNudgeMailProps | undefined {
  const called = msOf(facts.calledAt)
  if (Number.isNaN(called) || nowMs - called < WAIT_NUDGE_AFTER_MS) return undefined
  const read = readerOf(catalog, source, stallReadsOf(catalog))
  const { toolDenialId, ...rest } = facts
  const state = waitStateIn(catalog, read, workroom, {
    ...rest,
    askingPermission: facts.alive && facts.askingPermission,
    ...(facts.alive && toolDenialId ? { toolDenialId } : {}),
  })
  if (state.kind !== "waiting-user") return undefined
  const record = workroomIn(read, workroom)
  if (record === NO_RECORD) return undefined
  const nudged = new Set(record.nudgedWaits ?? [])
  if (state.waits.every(w => nudged.has(w.key))) return undefined
  return {
    workroom,
    room: record.name,
    work: state.work,
    workTitle: workTitleOf(catalog, read, state.work),
    minutes: Math.floor((nowMs - called) / 60_000),
    waits: [...state.waits] as UserWait[],
  }
}

// 読み口 source から、AI待機対象に全部答えた待ち催促の郵便の id の並び（まだ答えた時点を持たない物。参加者の居ないワークルームの物も）。
// 答えたかは、AI待機対象の鍵が今の AI待機対象に無くなったかで決める。ツールの許可と自動判定の断りの AI待機対象は常駐の覚えだけにあり、起動し直すと消えるので数えない（それだけの郵便は答えたにならない）
export function waitNudgesAnsweredFrom(catalog: CoreCatalog, source: RecordSource | undefined): string[] {
  const read = readerOf(catalog, source, stallReadsOf(catalog))
  const keysOf = new Map<string, ReadonlySet<string>>()
  const keysIn = (workroom: string): ReadonlySet<string> => {
    const known = keysOf.get(workroom)
    if (known) return known
    const keys = new Set(userWaitsIn(catalog, read, workroom, { askingPermission: false }).map(w => w.key))
    keysOf.set(workroom, keys)
    return keys
  }
  return mailsInOrder(read.find(MAIL.id, [])).flatMap(m => {
    if (m.mail !== WAIT_NUDGE_MAIL.id) return []
    const p = waitNudgeMailOf(m.props)
    if (!p || p.answeredAt) return []
    const counted = p.waits.filter(w => w.kind !== "permission" && w.kind !== "tool-denied")
    const keys = keysIn(p.workroom)
    return counted.length > 0 && counted.every(w => !keys.has(w.key)) ? [m.id] : []
  })
}
