// 停滞: 生きている参加者のワークルームが作業中のまま、最後に呼ばれてから決まった長さが過ぎ、利用者を待っていない様子。
// 決めるのは常駐だけで（常駐だけが知る事を使うため）、画面は常駐から受ける。常駐は、停滞した AI に 1 度だけ知らせる（stallNoticeOf の文）。
// マージ催促: 作業中で利用者を待っていない AI がターンを終えたとき、作業のブランチにほかのブランチにもリモートにも無いコミットがあれば、
// マージを頼むか次に待つ物を書き留めるよう催促する（mergeNudgeOf の文。常駐は作業とブランチの先頭のコミットの組には続けて送らない）
// worktree 重複通知: 参加者がほかの参加者の居る worktree を編集したとき、両方に相手と確かめるよう知らせる（worktreeNudgeFrom の文。組ごとに 1 度に絞るのは常駐）
import { z } from "zod"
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

// 利用者への AI待機対象 1 つ: 答えを待つ郵便（mail はその id）・郵便が消えても答えを待つ物（book の中のバインダ binder）・
// ツールの使用の許可・AI のプログラムの自動の判定に断られて止まった、その断り（denial はその id）。message（承認待ちの AI 間メッセージ）は、ある郵便を読むだけで、数えない（参加者は承認の前に届いた事を知らず、待っていない）。
// key は AI待機対象を見分ける鍵（待ち催促を AI待機対象 1 つに 1 度だけ送る覚えに使う）
export const UserWaitSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("mail"), key: z.string().min(1), mail: z.string().min(1) }),
  z.strictObject({
    kind: z.literal("binder"),
    key: z.string().min(1),
    book: z.string().min(1),
    binder: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal("message"),
    key: z.string().min(1),
    message: z.string().min(1),
    senderRoom: z.string(),
  }),
  z.strictObject({ kind: z.literal("permission"), key: z.string().min(1) }),
  z.strictObject({ kind: z.literal("tool-denied"), key: z.string().min(1), denial: z.string().min(1) }),
])

export type UserWait = z.output<typeof UserWaitSchema>

// 作業中の AI に送る催促のうち、送ってよい物（merge: マージ催促、goOn: 続行催促と停滞の知らせ、worktree: worktree 重複通知。答えない種類は止めない）
interface NudgeRules {
  readonly merge: boolean
  readonly goOn: boolean
  readonly worktree?: boolean
}

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // ワークルーム workroom の作業 work に、催促を送ってよいか（ワークフローの設定などで止める）。read は reads の種類だけを読める読み口。
    // 答える種類が無ければ、どれも送る。いくつも答えれば、どれかが止めた物は送らない
    aiNudgeRules?: {
      reads: readonly SubjectId[]
      rulesFor(workroom: string, work: WorkKey, read: RecordReader): NudgeRules
    }
  }
}

const ALL_NUDGES: NudgeRules = { merge: true, goOn: true, worktree: true }

// 読み口 source から、ワークルーム workroom の作業 work に送ってよい催促（aiNudgeRules を答える種類の全部が許す物）
function nudgeRulesIn(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
  work: WorkKey,
): NudgeRules {
  let rules = ALL_NUDGES
  for (const subject of catalog.subjects.values()) {
    const port = subject.aiNudgeRules
    if (!port) continue
    const got = port.rulesFor(workroom, work, readerOf(catalog, source, port.reads))
    rules = {
      merge: rules.merge && got.merge,
      goOn: rules.goOn && got.goOn,
      worktree: rules.worktree !== false && got.worktree !== false,
    }
  }
  return rules
}

// 最後に呼ばれてから停滞とするまでの長さ（ミリ秒）
const STALL_AFTER_MS = 12 * 60_000

// 常駐だけが知る、参加者 1 人の様子
export interface StallFacts {
  // 最後に呼ばれた時刻（呼ばれていなければ無い）
  readonly calledAt?: string
  // 生きているか（生きていない参加者は寝顔なので、停滞にしない）
  readonly alive: boolean
  // AI のプログラムがツールの使用の許可を利用者に求めていて、まだ答えが出ていないか（利用者を待っている）
  readonly askingPermission: boolean
  // AI のプログラムの自動の判定にツールの使用を断られて止まっているなら、その断りの id（利用者を待っている）
  readonly toolDenialId?: string
  // 最後の利用者トリガートークのときの作業のレコード（無ければ無い）
  readonly talkedOn?: WorkKey
  // 最後にターンが始まった時刻（無ければ無い）
  readonly turnStartedAt?: string
}

// ワークルーム workroom の停滞の答え: 停滞なら、知らせの文 notice と、文を書いたプラグイン plugin（常駐が AI に届く行の出どころに出す）。
// 停滞していても AI に知らせないとき（続行催促が止められている）は、notice と plugin を持たない（印だけを出す）
export type StallAnswer =
  | { readonly stalled: false }
  | { readonly stalled: true; readonly notice?: undefined }
  | { readonly stalled: true; readonly notice: string; readonly plugin: string }

const NO_STALL: StallAnswer = { stalled: false }

// 機能台帳 catalog で、停滞を決めるのに読む種類
export const stallReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([
    WORKROOM.id,
    MAIL.id,
    ...workroomWorkReadsOf(catalog),
    ...awaitsUserReadsOf(catalog),
    ...workRecordNameReadsOf(catalog),
  ]),
]

// 時刻の文字 at（読めなければ NaN）
export const msOf = (at: string | undefined): number => (at ? Date.parse(at) : Number.NaN)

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

// 利用者への AI待機対象を決めるのに要る、常駐だけが知る様子（待ち催促の郵便の画面は、許可を待っているかで出し分けないので askingPermission を false で渡す。
// 鳥の許可待ちの印は、常駐が participant-live で知らせる別の物）
type UserWaitFacts = Pick<StallFacts, "askingPermission" | "toolDenialId" | "turnStartedAt">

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
  ]
  if (facts.askingPermission) waits.push({ kind: "permission", key: `permission:${facts.turnStartedAt ?? ""}` })
  if (facts.toolDenialId)
    waits.push({ kind: "tool-denied", key: `tool-denied:${facts.toolDenialId}`, denial: facts.toolDenialId })
  return waits
}

// 読み口 read から、ワークルーム workroom の参加者の待ちの様子（facts は常駐だけが知る様子）。停滞とマージ催促と待ち催促が共に使う
export function waitStateIn(catalog: CoreCatalog, read: RecordReader, workroom: string, facts: StallFacts): WaitState {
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
  source: RecordSource | undefined,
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
  if (!nudgeRulesIn(catalog, source, workroom, work).goOn) return { stalled: true }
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
  if (work === undefined || !nudgeRulesIn(catalog, source, workroom, work).merge) return { nudge: false }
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
  if (!nudgeRulesIn(catalog, source, workroom, work).goOn) return { nudge: false }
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
): StallAnswer =>
  workroomStallIn(catalog, source, readerOf(catalog, source, stallReadsOf(catalog)), workroom, facts, nowMs)

// 停滞した AI に 1 度だけ送る文（title は作業の名前、ms は最後に呼ばれてからの長さ）
const stallNoticeOf = (title: string, ms: number): string =>
  `You have had no movement for ${Math.floor(ms / 60_000)} minutes while holding your current work ${title}, and you are not waiting for the user's answer. ` +
  "Go on with it. If you are waiting for something matomezu does not know, such as a background task, keep waiting. " +
  "If you are waiting for another AI's reply, ask the user once with @matomezu/question:question-ask whether to keep waiting for it (to wait, or to write what to do instead): " +
  `when the user tells you to wait (or already did for this wait), perform ${WAIT_ALLOW.id} and keep waiting; otherwise do as the user writes.`

// worktree 重複通知の組の片方: ワークルームの id workroom と名前 name、ほかのホストの参加者ならそのホストエイリアス host、フックが読んだブランチ branch（読めなければ無い）
export interface WorktreeSide {
  readonly workroom: string
  readonly name: string
  readonly host?: string
  readonly branch?: string
}

// worktree 重複通知の答え: 編集した側 editor と、その worktree に居る側 other のそれぞれに送る文（送らない側は無い）。文を書いたプラグインは plugin。
// 編集したのがサブエージェントなら、editor はそのサブエージェントに、conversation は親の会話に送る
export interface WorktreeNudgeAnswer {
  readonly plugin: string
  readonly editor?: string
  readonly conversation?: string
  readonly other?: string
}

// 読み口 source から、ワークルーム editor の参加者が、ワークルーム other の参加者の居る worktree を編集したときに、それぞれへ送る文。
// 作業中の側は、その作業の aiNudgeRules が許すときだけ送る（作業が無ければ送る）。ほかのホストの側には文を作らない（同機ホストの、居るだけの AI には知らせない）
export function worktreeNudgeFrom(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  editor: WorktreeSide,
  other: WorktreeSide,
): WorktreeNudgeAnswer {
  const read = readerOf(catalog, source, stallReadsOf(catalog))
  const allowed = (side: WorktreeSide) => {
    if (side.host !== undefined) return false
    const work = workroomWorkIn(catalog, read, side.workroom)
    return (
      work === "unknown" || work.kind !== "working" || nudgeRulesIn(catalog, source, side.workroom, work.key).worktree
    )
  }
  return {
    plugin: kit.id,
    ...(allowed(editor)
      ? { editor: worktreeEditorNoticeOf(other), conversation: worktreeConversationNoticeOf(other) }
      : {}),
    ...(allowed(other) ? { other: worktreeOtherNoticeOf(editor) } : {}),
  }
}

// 相手 side を名指す言い方（ほかのホストならホストエイリアスを添え、読めたブランチも添える）
const worktreeSideOf = (side: WorktreeSide): string =>
  `AI of workroom ${side.name}${side.host === undefined ? "" : ` on host ${side.host}`}` +
  (side.branch ? ` (branch ${side.branch})` : "")

// worktree 重複通知の、編集した側への文（other はその worktree に居る側）
const worktreeEditorNoticeOf = (other: WorktreeSide): string =>
  `You are editing files in a Git worktree where the ${worktreeSideOf(other)} is working too. ` +
  "Before you go on editing there, ask that AI with send_message whether it edits the same worktree, and agree on who edits which files. " +
  "If it only reads or consults there, go on. matomezu does not stop your edits and tells you this once for that AI."

// worktree 重複通知の、サブエージェントが編集した会話への文（サブエージェントには worktreeEditorNoticeOf を渡してある。相手の返事は、サブエージェントでなく会話に届く）
const worktreeConversationNoticeOf = (other: WorktreeSide): string =>
  `Your subagent is editing files in a Git worktree where the ${worktreeSideOf(other)} is working too. ` +
  "The subagent was told to ask that AI with send_message, but the answer comes to you, not to the subagent: " +
  "agree with that AI on who edits which files, and tell your subagent. " +
  "If that AI only reads or consults there, go on. matomezu does not stop the edits and tells you this once for that AI."

// worktree 重複通知の、その worktree に居る側への文（editor は編集した側）
const worktreeOtherNoticeOf = (editor: WorktreeSide): string =>
  `The ${worktreeSideOf(editor)} started editing files in the Git worktree where you are working. ` +
  "If you edit files there too, agree with that AI with send_message on who edits which files. " +
  "matomezu tells you this once for that AI."
