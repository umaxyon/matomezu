// 停滞: 生きている参加者のワークルームが作業中のまま、最後に呼ばれてから決まった長さが過ぎ、利用者を待っていない様子。
// 決めるのは常駐だけで（常駐だけが知る事を使うため）、画面は常駐から受ける。常駐は、停滞した AI に 1 度だけ知らせる（stallNoticeOf の文）。
// マージ催促: 作業中で利用者を待っていない AI がターンを終えたとき、作業のブランチにほかのブランチにもリモートにも無いコミットがあれば、
// マージを頼むか次に待つ物を書き留めるよう催促する（mergeNudgeOf の文。常駐は作業とブランチの先頭のコミットの組には続けて送らない）
import type { CoreCatalog } from "../../../core/core-catalog"
import { sameWorkKey, type WorkKey } from "../../../core/folders"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { awaitingMailsFrom, awaitingWithoutMailFrom, awaitsUserReadsOf } from "../mail/awaits"
import { mailsInOrder } from "../mail/mail"
import { MAIL } from "../mail/subject"
import { workRecordNameReadsOf, workroomWorkIn, workroomWorkReadsOf, workTitleOf } from "../participant/activity"
import { WAIT_ALLOW } from "../participant/wait-allow"
import { WORKROOM, workroomIn } from "../participant/workroom"
import { type UserWait, WAIT_NUDGE_MAIL, type WaitNudgeMailProps, waitNudgeMailOf } from "../wait-nudge/mail"

// 最後に呼ばれてから停滞とするまでの長さ（ミリ秒）
const STALL_AFTER_MS = 12 * 60_000
// 利用者を待ったまま、最後に呼ばれてから待ち催促するまでの長さ（ミリ秒）
const WAIT_NUDGE_AFTER_MS = 60 * 60_000

// 常駐だけが知る、参加者 1 人の様子
export interface StallFacts {
  // 最後に呼ばれた時刻（呼ばれていなければ無い）
  readonly calledAt?: string
  // 生きているか（生きていない参加者は寝顔なので、停滞にしない）
  readonly alive: boolean
  // AI のプログラムがツールの使用の許可を利用者に求めていて、まだ答えが出ていないか（利用者を待っている）
  readonly askingPermission: boolean
  // 最後の利用者トリガートークのときの作業のレコード（無ければ無い）
  readonly talkedOn?: WorkKey
  // 最後にターンが始まった時刻（無ければ無い）
  readonly turnStartedAt?: string
  // その参加者へ届いた、承認待ちの AI 間メッセージ（id と送り手のワークルームの名前。無ければ空）
  readonly pendingMessages: readonly { readonly id: string; readonly senderRoom: string }[]
}

// ワークルーム workroom の停滞の答え: 停滞なら、知らせの文 notice と、文を書いたプラグイン plugin（常駐が AI に届く行の出どころに出す）
export type StallAnswer =
  | { readonly stalled: false }
  | { readonly stalled: true; readonly notice: string; readonly plugin: string }

const NO_STALL: StallAnswer = { stalled: false }

// 機能台帳 catalog で、停滞を決めるのに読む種類
const stallReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([
    WORKROOM.id,
    MAIL.id,
    ...workroomWorkReadsOf(catalog),
    ...awaitsUserReadsOf(catalog),
    ...workRecordNameReadsOf(catalog),
  ]),
]

// 時刻の文字 at（読めなければ NaN）
const msOf = (at: string | undefined): number => (at ? Date.parse(at) : Number.NaN)

// ワークルームの参加者の待ちの様子: 作業中でない（not-working）・利用者が待たせている（held: 待つと答えた作業で利用者がまだ話しかけていない・待つ許しを名乗ってから次のターンが始まっていない）・
// 利用者の答えを待っている（waiting-user: AI待機対象の並び waits）・利用者を待っていない（idle）。作業中なら work はその作業のレコード
type WaitState =
  | { readonly kind: "not-working" }
  | { readonly kind: "held"; readonly work: WorkKey }
  | { readonly kind: "waiting-user"; readonly work: WorkKey; readonly waits: readonly UserWait[] }
  | { readonly kind: "idle"; readonly work: WorkKey }

// 利用者への AI待機対象の並びを決めるのに読む種類（userWaitsIn）
export const userWaitReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([MAIL.id, ...awaitsUserReadsOf(catalog)]),
]

// 利用者への AI待機対象を決めるのに要る、常駐だけが知る様子（画面は許可を知らないので askingPermission を false で渡す）
type UserWaitFacts = Pick<StallFacts, "pendingMessages" | "askingPermission" | "turnStartedAt">

// 読み口 read から、ワークルーム workroom の参加者の利用者への AI待機対象の並び（facts は常駐だけが知る様子）。AI待機対象の鍵はここだけで作る。
// 待ち催促の判定と、待ち催促の郵便の画面（今も待っているか）が共に使う
export function userWaitsIn(
  catalog: CoreCatalog,
  read: RecordReader,
  workroom: string,
  facts: UserWaitFacts,
): UserWait[] {
  const mailbox = mailsInOrder(read.find(MAIL.id, []))
  const waits: UserWait[] = [
    ...awaitingMailsFrom(catalog, read, mailbox, workroom).map(m => ({
      kind: "mail" as const,
      key: `mail:${m.id}`,
      mail: m.id,
    })),
    ...awaitingWithoutMailFrom(catalog, read, mailbox, workroom).map(a => ({
      kind: "binder" as const,
      key: `binder:${a.id}`,
      book: a.book,
      binder: a.binder,
    })),
    ...facts.pendingMessages.map(m => ({
      kind: "message" as const,
      key: `message:${m.id}`,
      message: m.id,
      senderRoom: m.senderRoom,
    })),
  ]
  if (facts.askingPermission) waits.push({ kind: "permission", key: `permission:${facts.turnStartedAt ?? ""}` })
  return waits
}

// 読み口 read から、ワークルーム workroom の参加者の待ちの様子（facts は常駐だけが知る様子）。停滞とマージ催促と待ち催促が共に使う
function waitStateIn(catalog: CoreCatalog, read: RecordReader, workroom: string, facts: StallFacts): WaitState {
  const work = workroomWorkIn(catalog, read, workroom)
  if (work === "unknown" || work.kind !== "working") return { kind: "not-working" }
  // 待つと答えた作業になってから、利用者がまだ話しかけていなければ、利用者の指示を待っている
  if (work.afterSwitch === "wait" && !sameWorkKey(facts.talkedOn, work.key)) return { kind: "held", work: work.key }
  // 利用者の許しで待っていると名乗ってから、まだ次のターンが始まっていない
  const room = workroomIn(read, workroom)
  const allowed = msOf(room === NO_RECORD ? undefined : room.waitAllowedAt)
  const turn = msOf(facts.turnStartedAt)
  if (!Number.isNaN(allowed) && (Number.isNaN(turn) || turn < allowed)) return { kind: "held", work: work.key }
  const waits = userWaitsIn(catalog, read, workroom, facts)
  if (waits.length > 0) return { kind: "waiting-user", work: work.key, waits }
  return { kind: "idle", work: work.key }
}

// 読み口 read から、ワークルーム workroom が作業中で、その参加者が利用者を待っていないなら、作業のレコード（ほかは undefined）
function idleWorkIn(
  catalog: CoreCatalog,
  read: RecordReader,
  workroom: string,
  facts: StallFacts,
): WorkKey | undefined {
  const state = waitStateIn(catalog, read, workroom, facts)
  return state.kind === "idle" ? state.work : undefined
}

// 読み口 read から、ワークルーム workroom の参加者が、時点 nowMs に停滞しているか（facts は常駐だけが知る様子）
function workroomStallIn(
  catalog: CoreCatalog,
  read: RecordReader,
  workroom: string,
  facts: StallFacts,
  nowMs: number,
): StallAnswer {
  if (!facts.alive) return NO_STALL
  const called = msOf(facts.calledAt)
  if (Number.isNaN(called) || nowMs - called < STALL_AFTER_MS) return NO_STALL
  const work = idleWorkIn(catalog, read, workroom, facts)
  if (work === undefined) return NO_STALL
  return {
    stalled: true,
    notice: stallNoticeOf(workTitleOf(catalog, read, work), nowMs - called),
    plugin: kit.id,
  }
}

// AI のフックがターンの終わりに読んだ、AI のプログラムが動くディレクトリの git のブランチ
export interface BranchFacts {
  // ブランチの名前
  readonly branch: string
  // ほかのローカルのブランチにもリモートの参照にも無い、そのブランチのコミットの数
  readonly only: number
}

// マージ催促の答え: 催促するなら、送る文 notice と、文を書いたプラグイン plugin と、催促した作業のレコード work（常駐が 1 度の覚えに使う）
export type MergeNudgeAnswer =
  | { readonly nudge: false }
  | { readonly nudge: true; readonly notice: string; readonly plugin: string; readonly work: WorkKey }

// 読み口 source から、ターンを終えたワークルーム workroom の参加者にマージを催促するか（facts は常駐だけが知る様子、branch はフックが読んだブランチ）
export function workroomMergeNudgeFrom(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
  facts: StallFacts,
  branch: BranchFacts,
): MergeNudgeAnswer {
  if (branch.only <= 0) return { nudge: false }
  const read = readerOf(catalog, source, stallReadsOf(catalog))
  const work = idleWorkIn(catalog, read, workroom, facts)
  if (work === undefined) return { nudge: false }
  return { nudge: true, notice: mergeNudgeOf(workTitleOf(catalog, read, work), branch), plugin: kit.id, work }
}

// マージ催促の文（title は作業の名前）
const mergeNudgeOf = (title: string, { branch, only }: BranchFacts): string =>
  `You ended your turn while holding your current work ${title}, not waiting for the user's answer, and your branch ${branch} has ` +
  `${only === 1 ? "1 commit" : `${only} commits`} that no other branch and no remote has. ` +
  "If the work is done, have it merged as your project's workflow tells (such as putting it in the merge queue or asking the administrator). " +
  "If it is not done, write down what you wait for next (such as in your workroom note). " +
  "If you are waiting for something matomezu does not know, such as a background task or the merge queue, just end your turn."

// 続行催促の答え: 催促するなら、AI に渡す文 notice と、文を書いたプラグイン plugin と、催促した作業のレコード work（常駐が作業ごとに 1 度の覚えに使う）
export type GoOnNudgeAnswer =
  | { readonly nudge: false }
  | { readonly nudge: true; readonly notice: string; readonly plugin: string; readonly work: WorkKey }

// 読み口 source から、ターンを終えようとするワークルーム workroom の参加者に、今の作業を続けるよう促すか（facts は常駐だけが知る様子）。
// 作業中で利用者を待っておらず、利用者がその作業でまだ話しかけていないとき（振られたが声を掛けられていない）に促す。作業ごとに 1 度に絞るのは常駐
export function workroomGoOnNudgeFrom(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
  facts: StallFacts,
): GoOnNudgeAnswer {
  const read = readerOf(catalog, source, stallReadsOf(catalog))
  const work = idleWorkIn(catalog, read, workroom, facts)
  if (work === undefined || sameWorkKey(facts.talkedOn, work)) return { nudge: false }
  return { nudge: true, notice: goOnNudgeOf(workTitleOf(catalog, read, work)), plugin: kit.id, work }
}

// 続行催促の文（title は作業の名前）
const goOnNudgeOf = (title: string): string =>
  `You are ending your turn while holding your current work ${title}, not waiting for the user's answer. ` +
  "If you have not finished it, go on with it now in this turn, without waiting to be told: what you are asked is in its record. " +
  "If it is done, do what your project's workflow tells for finished work (such as having it merged or asking whether it may be closed). " +
  "If you are waiting for something matomezu does not know, such as a background task, just end your turn."

// 読み口 source から、ワークルーム workroom の停滞の答え（workroomStallIn。読むのは stallReadsOf の種類だけ）
export const workroomStallFrom = (
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
  facts: StallFacts,
  nowMs: number,
): StallAnswer => workroomStallIn(catalog, readerOf(catalog, source, stallReadsOf(catalog)), workroom, facts, nowMs)

// 停滞した AI に 1 度だけ送る文（title は作業の名前、ms は最後に呼ばれてからの長さ）
const stallNoticeOf = (title: string, ms: number): string =>
  `You have had no movement for ${Math.floor(ms / 60_000)} minutes while holding your current work ${title}, and you are not waiting for the user's answer. ` +
  "Go on with it. If you are waiting for something matomezu does not know, such as a background task, keep waiting. " +
  "If you are waiting for another AI's reply, ask the user once with @matomezu/question:question-ask whether to keep waiting for it (to wait, or to write what to do instead): " +
  `when the user tells you to wait (or already did for this wait), perform ${WAIT_ALLOW.id} and keep waiting; otherwise do as the user writes.`

// 読み口 source から、時点 nowMs のワークルーム workroom に送る待ち催促の郵便の中身（送らなければ undefined。facts は常駐だけが知る様子）。
// 送るのは、ワークルームの参加者が作業中で利用者の答えを待ち（待たせている物は除く）、最後に呼ばれてから決まった長さが過ぎ、まだ催促していない AI待機対象があるとき。
// 参加者が生きているかは問わない（郵便・バインダ・AI 間メッセージの AI待機対象は、AI が生きていなくても利用者を待つ）。ツールの許可は常駐の覚えだけにあるので、生きているときだけ数える。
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
  const state = waitStateIn(catalog, read, workroom, {
    ...facts,
    askingPermission: facts.alive && facts.askingPermission,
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

// 読み口 source から、AI待機対象に全部答えた待ち催促の郵便の id の並び（まだ答えた時点を持たない物。参加者の居ないワークルームの物も）。pendingMessages は承認待ちの AI 間メッセージの全部。
// 答えたかは、AI待機対象の鍵が今の AI待機対象に無くなったかで決める。ツールの許可の AI待機対象は常駐の覚えだけにあり、起動し直すと消えるので数えない（許可の AI待機対象だけの郵便は答えたにならない）
export function waitNudgesAnsweredFrom(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  pendingMessages: StallFacts["pendingMessages"],
): string[] {
  const read = readerOf(catalog, source, stallReadsOf(catalog))
  const keysOf = new Map<string, ReadonlySet<string>>()
  const keysIn = (workroom: string): ReadonlySet<string> => {
    const known = keysOf.get(workroom)
    if (known) return known
    const keys = new Set(
      userWaitsIn(catalog, read, workroom, { pendingMessages, askingPermission: false }).map(w => w.key),
    )
    keysOf.set(workroom, keys)
    return keys
  }
  return mailsInOrder(read.find(MAIL.id, [])).flatMap(m => {
    if (m.mail !== WAIT_NUDGE_MAIL.id) return []
    const p = waitNudgeMailOf(m.props)
    if (!p || p.answeredAt) return []
    const counted = p.waits.filter(w => w.kind !== "permission")
    const keys = keysIn(p.workroom)
    return counted.length > 0 && counted.every(w => !keys.has(w.key)) ? [m.id] : []
  })
}
