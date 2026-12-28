// 参加者・ワークルームのレコードと、最後に呼ばれた時刻・モデルとブランチを読むフック
import { useCallback, useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import { isVisitor } from "../../../core/actor"
import type { RefreshMode } from "../../../core/def/action"
import type { WorkKey } from "../../../core/folders"
import { parsedRecord, readerOf, sourceOf, windowRow } from "../../../core/record-source"
import { NO_RECORD, type Records } from "../../../core/records"
import { isParticipantAlive } from "../../../core/settings"
import type {
  DeniedCall,
  PendingMessage,
  PermissionAnswer,
  PermissionAsk,
  PermissionCall,
} from "../../../store/host-state"
import type { ContextUse, ParticipantLive } from "../../../store/state"
import { useActor, useInstance, useMatomezuState } from "../../../ui/store-context"
import { useActions, useCoreCatalog, useUserSetting } from "../../../ui/view-hooks"
import { ANSWER_RECEIPT, type AnswerReceiptRow, isAnswerReceipt, type SheetOrReceipt } from "../answer-sheet/receipt"
import { ANSWER_SHEET, type AnswerSheet } from "../answer-sheet/sheet"
import { kit } from "../kit"
import { refusalToast } from "../utils/refusal"
import { useNow } from "../utils/useNow"
import {
  ADMIN_MARK,
  ADMIN_MARK_ID,
  ADMIN_SET,
  PARTICIPANT,
  PARTICIPANT_REMOVE,
  type Participant,
  WORKROOM,
  WORKROOM_REMOVE,
  WORKROOM_UPDATE,
  type Workroom,
} from "."
import { workroomActivityOf } from "./activity"
import { adminBookIn, NO_ADMIN_BOOK } from "./admin-book"
import { CONTEXT_SCALE, type ContextGauge, contextGauge, contextScaleOf, type NO_CONTEXT_USE } from "./context-gauge"
import { REFRESH_ASK } from "./refresh-ask"
import { adminRoomOf, isWorkingUnreached, NOT_STALLED, type WorkroomRow, workroomRows } from "./rows"
import {
  type FoundWorkerBook,
  foundWorkerBookOf,
  NO_WORKER_BOOK,
  workerBookOf,
  workerBookReadsOf,
  workerBookWorkOf,
} from "./worker-book"
import { NOT_CALLED, type Presence } from "./workroom"

// 参加者のレコード（種類 PARTICIPANT。要求が届いた順）と、ワークルームのレコード（作った順）。
// 種類の表が同じ値の間は、並べた物を覚えて使う
const NO_ROWS: readonly never[] = []
function sortedBy<T extends { id: string }>(key: keyof T) {
  const kept = new WeakMap<object, readonly T[]>()
  return (records: Readonly<Record<string, unknown>> | undefined): readonly T[] => {
    if (!records) return NO_ROWS
    const hit = kept.get(records)
    if (hit) return hit
    const rows = (Object.values(records) as T[]).sort(
      (a, b) => String(a[key]).localeCompare(String(b[key])) || a.id.localeCompare(b.id),
    )
    kept.set(records, rows)
    return rows
  }
}
const participantsIn = sortedBy<Participant>("requestedAt")
const workroomsIn = sortedBy<Workroom>("createdAt")
export const useParticipants = (): readonly Participant[] =>
  useMatomezuState(useShallow(s => participantsIn(s.records[PARTICIPANT.id])))
export const useWorkrooms = (): readonly Workroom[] =>
  useMatomezuState(useShallow(s => workroomsIn(s.records[WORKROOM.id])))

// 参加者の id → 最後に呼ばれた時刻
const useParticipantCalls = (): Readonly<Record<string, string>> => useMatomezuState(s => s.participantCalls)

// 参加者の id → AI のフックが知らせたモデルと、MCP が添えた git のブランチ
export const useParticipantLive = (): Readonly<Record<string, ParticipantLive>> =>
  useMatomezuState(s => s.participantLive)

// 準備中でない参加者の id
const useParticipantReady = (): readonly string[] => useMatomezuState(s => s.participantReady)

// 送り先の参加者 receiver の承認待ちの最初の 1 通（無ければ undefined）
export const usePendingMessageFor = (receiver: string): PendingMessage | undefined =>
  useMatomezuState(s => s.pendingMessages.find(m => m.receiver === receiver))

// 承認待ちの 1 通（id）。承認・キャンセルで消えれば undefined
export const usePendingMessageById = (id: string): PendingMessage | undefined =>
  useMatomezuState(s => s.pendingMessages.find(m => m.id === id))

// 承認・キャンセルを常駐に頼む（答えは知らせでも入る）。頼めなければ投げる
export const useAnswerMessage = (): ((id: string, answer: "approve" | "cancel") => Promise<void>) =>
  useInstance().answerMessage

// 参加者の、画面で答えられる許可の問いのうち、いちばん古い物（無ければ undefined）
export const usePermissionAskOf = (participant: string): PermissionAsk | undefined =>
  useMatomezuState(s => s.permissionAsks.find(a => a.participant === participant))

// 許可の問いの中身を読む（もう答えを待っていなければ undefined）。読めなければ投げる
export const useReadPermissionCall = (): ((id: string) => Promise<PermissionCall | undefined>) =>
  useInstance().permissionCall

// 許可の問いに答える（並びから消えるのは知らせで入る）。頼めなければ投げる
export const useAnswerPermission = (): ((id: string, answer: PermissionAnswer) => Promise<void>) =>
  useInstance().answerPermission

// 自動判定の断りの中身を読む（もう止まっていなければ undefined）。読めなければ投げる
export const useReadDeniedCall = (): ((id: string) => Promise<DeniedCall | undefined>) => useInstance().deniedCall

// 自動判定の断りの印を消す（並びから消えるのは知らせで入る）。頼めなければ投げる
export const useDismissDenial = (): ((id: string) => Promise<void>) => useInstance().dismissDenial

// 参加者が生きているかを決める関数（最後に呼ばれた時刻と、起こす知らせを渡せる matomezu watch がつながっているかと、今の時刻から。参加の有効時間の設定で決まる）
export function useIsAlive(): (presence: Presence, nowMs: number) => boolean {
  const catalog = useCoreCatalog()
  const settings = useMatomezuState(s => s.settings)
  return useCallback(
    (presence, nowMs) =>
      isParticipantAlive(
        catalog,
        settings,
        { calledAt: presence.calledAt === NOT_CALLED ? undefined : presence.calledAt, wake: presence.wake },
        nowMs,
      ),
    [catalog, settings],
  )
}

// 様子 presence の参加者が今生きているか（時が経つと変わるので、30 秒ごとに見直す）
export function useAliveNow(presence: Presence): boolean {
  const isAlive = useIsAlive()
  const nowMs = useNow(30_000)
  return isAlive(presence, nowMs)
}

// 停滞している参加者の、最後に呼ばれてからの分（停滞していない・呼ばれていなければ NOT_STALLED。30 秒ごとに数え直す）
export function useStalledMinutes(row: { stalled: boolean; calledAt: string }): number | typeof NOT_STALLED {
  const nowMs = useNow(30_000)
  const called = Date.parse(row.calledAt)
  if (!row.stalled || Number.isNaN(called)) return NOT_STALLED
  return Math.max(0, Math.floor((nowMs - called) / 60_000))
}

// 起こす知らせの通り道が切れた参加者を、ターンの途中と見せるか（isWorkingUnreached。30 秒ごとに見直す）
export function useWorkingUnreached(row: Pick<WorkroomRow, "workingUnreached" | "calledAt">): boolean {
  return isWorkingUnreached(row, useNow(30_000))
}

// 参加者の id → 生きているかを決める様子
export function usePresenceOf(): (participant: string) => Presence {
  const calls = useParticipantCalls()
  const live = useParticipantLive()
  return useCallback(
    (participant: string) => ({ calledAt: calls[participant] ?? NOT_CALLED, wake: live[participant]?.wake ?? "none" }),
    [calls, live],
  )
}

// 管理者のワークルームの id（管理者の印が無い・none・後任待ちなら undefined）
export function useAdminRoom(): string | undefined {
  const mark = useMatomezuState(s => parsedRecord(ADMIN_MARK, s.records[ADMIN_MARK.id]?.[ADMIN_MARK_ID]))
  return adminRoomOf(mark === NO_RECORD ? undefined : mark)
}

// ワークルームごとの行（管理者のワークルームが先頭）。生きているかは、行の calledAt と wake から決める
export function useWorkroomRows(): readonly WorkroomRow[] {
  const catalog = useCoreCatalog()
  const rooms = useWorkrooms()
  const participants = useParticipants()
  const admin = useAdminRoom()
  const ready = useParticipantReady()
  const live = useParticipantLive()
  const denials = useMatomezuState(s => s.toolDenials)
  const calls = useParticipantCalls()
  // ビジターの窓には、shownToVisitors を書かない参加者のレコードを常駐が渡さない（いないのでなく、分からない）
  const unreached = isVisitor(useActor()) && catalog.subjects.get(PARTICIPANT.id)?.shownToVisitors !== true
  const activities = useMatomezuState(
    useShallow(s => Object.fromEntries(rooms.map(r => [r.id, workroomActivityOf(catalog, s.records, r.id)]))),
  )
  return useMemo(
    () =>
      workroomRows({
        rooms,
        participants,
        admin,
        ready,
        live,
        denials,
        calls,
        activities,
        ...(unreached && { unreached }),
      }),
    [rooms, participants, admin, ready, live, denials, calls, activities, unreached],
  )
}

// アクションを 1 件行う関数（useActions の perform）。成功なら ok が true で result を持ち、断られたら ok が false
type Do = (
  id: string,
  args: object,
  on?: { record: string },
) => { ok: boolean; result?: unknown; reason?: string; permission?: string }

// ワークルームを動かす関数（ワークルームを出る・消す・管理者にする・鳥の配色を変える）。どれも 1 つのアクションで行って、断られたら断りをトーストで知らせ、行えたかを返す。
// 消すときは、いる参加者 occupant も同じアクションで外す
export interface WorkroomActions {
  leave: (occupant: string) => boolean
  remove: (room: string, occupant?: string) => boolean
  makeAdmin: (room: string) => boolean
  setSessionRename: (room: string, sessionRename: boolean | null) => boolean
  setPalette: (room: string, palette: string) => boolean
}

export function useWorkroomActions(): WorkroomActions {
  const { perform, showToast } = useActions()
  const catalog = useCoreCatalog()
  // 管理者の印が在れば、その印を書き換える（無ければ作る）
  const marked = useMatomezuState(s => s.records[ADMIN_MARK.id]?.[ADMIN_MARK_ID] !== undefined)
  return useMemo(() => {
    const doing = perform as unknown as Do
    const settle = (done: ReturnType<Do>) => {
      if (!done.ok)
        showToast(
          refusalToast(
            catalog,
            { reason: done.reason ?? "", ...(done.permission ? { permission: done.permission } : {}) },
            kit.message("Could not change the workroom"),
          ),
        )
      return done.ok
    }
    return {
      leave: occupant => settle(doing(PARTICIPANT_REMOVE.id, {}, { record: occupant })),
      remove: (room, occupant) =>
        settle(doing(WORKROOM_REMOVE.id, occupant === undefined ? {} : { occupant }, { record: room })),
      makeAdmin: room =>
        settle(doing(ADMIN_SET.id, { workroom: room }, ...(marked ? [{ record: ADMIN_MARK_ID }] : []))),
      setSessionRename: (room, sessionRename) => settle(doing(WORKROOM_UPDATE.id, { sessionRename }, { record: room })),
      setPalette: (room, palette) => settle(doing(WORKROOM_UPDATE.id, { palette }, { record: room })),
    }
  }, [perform, showToast, catalog, marked])
}

// ワークルーム room に入っている参加者 participant の AI に、切りのよい所でノートを直して、やり方 mode のリフレッシュリクエストを出すよう頼む（リフレッシュを頼むアクション）。
// 常駐の答えを待ち、頼めたかを返す（画面の手元で断られても、常駐が届けられずに断っても false）
export function useAskRefresh(): (room: string, participant: string, mode: RefreshMode) => Promise<boolean> {
  const { performConfirmed } = useActions()
  return useCallback(
    async (room, participant, mode) =>
      (await performConfirmed(REFRESH_ASK.id, { participant, mode }, { record: room })).ok,
    [performConfirmed],
  )
}

const NO_PAGES: readonly string[] = []

// workKey が key のワーカーブック（worker-books の中の実のブック）と、その中のページ（まだ無ければ NO_WORKER_BOOK）。ページが足されると描き直す
export function useWorkerBook(key: WorkKey): FoundWorkerBook | typeof NO_WORKER_BOOK {
  // ブックとページの並びを分けて読む（並びは中身で比べる）
  const book = useMatomezuState(s => {
    const found = foundWorkerBookOf(s.folders, key)
    return found === NO_WORKER_BOOK ? NO_WORKER_BOOK : found.book
  })
  const pages = useMatomezuState(
    useShallow(s => {
      const found = foundWorkerBookOf(s.folders, key)
      return found === NO_WORKER_BOOK ? NO_PAGES : found.pages
    }),
  )
  return useMemo(() => (book === NO_WORKER_BOOK ? NO_WORKER_BOOK : { book, pages }), [book, pages])
}

// ワーカーブックのアンサーシートとアンサー控え（ワーカーブックがまだ無ければ NO_WORKER_BOOK_ASKS）
export interface WorkerBookAsks {
  sheets: readonly AnswerSheet[]
  receipts: readonly AnswerReceiptRow[]
}
const NO_WORKER_BOOK_ASKS: WorkerBookAsks = { sheets: [], receipts: [] }

// workKey が key のワーカーブックの、アンサーシートとアンサー控え。定義の record に合わない物は返さない（控えは、後読みフィールドを除いた形で確かめる）
export function useWorkerBookAsks(key: WorkKey): WorkerBookAsks {
  const found = useWorkerBook(key)
  const sheets = useMatomezuState(s => s.records[ANSWER_SHEET.id])
  const receipts = useMatomezuState(s => s.records[ANSWER_RECEIPT.id])
  return useMemo(() => {
    if (found === NO_WORKER_BOOK) return NO_WORKER_BOOK_ASKS
    const book = found.book
    return {
      sheets: Object.values(sheets ?? {}).flatMap(r => {
        const parsed = ANSWER_SHEET.record.safeParse(r)
        return parsed.success && parsed.data.book === book ? [parsed.data] : []
      }),
      receipts: Object.values(receipts ?? {}).flatMap(r => {
        const row = windowRow(ANSWER_RECEIPT, r)
        return row !== NO_RECORD && row.book === book ? [row] : []
      }),
    }
  }, [found, sheets, receipts])
}

// 管理者のブックの id（まだ無ければ NO_ADMIN_BOOK）。管理者を置いていなくても在る
export function useAdminBook(): string | typeof NO_ADMIN_BOOK {
  return useMatomezuState(s => adminBookIn(s.folders) ?? NO_ADMIN_BOOK)
}

// ワークルーム room のワーカーブック（今の作業の物。作業が無いか、ワーカーブックを持てない作業なら、ワークルーム自身の物）
export function useWorkroomWorkerBook(room: string): FoundWorkerBook | typeof NO_WORKER_BOOK {
  const catalog = useCoreCatalog()
  const key = useMatomezuState(
    useShallow(s => {
      const read = readerOf(catalog, sourceOf(s.records as Records), workerBookReadsOf(catalog))
      const { workKey } = workerBookOf(catalog, read, room)
      return [workKey.subject, workKey.id] as const
    }),
  )
  return useWorkerBook(useMemo(() => ({ subject: key[0], id: key[1] }), [key[0], key[1]]))
}

// 参加者の会話の今のコンテキストの量 use を、利用者の設定の上限（context-scale）で見せる形（棒を出さないなら NO_CONTEXT_USE）
export function useContextGauge(use: ContextUse | typeof NO_CONTEXT_USE): ContextGauge | typeof NO_CONTEXT_USE {
  const scale = contextScaleOf(useUserSetting(CONTEXT_SCALE.id))
  return useMemo(() => contextGauge(use, scale), [use, scale])
}

// アンサーシートかアンサー控えのクエスチョン: ワーカーブックに在るシート・控えの、そのブックの作業のレコード（work）と、クエスチョンの名前（title）。
// 名前は、シートならクエスチョン（バインダ）の今の名前、控えならサブミットの時の名前（クエスチョンはもう無い）。
// ワーカーブックに無い物・クエスチョンが無くなったシートは入れない。ブックの中身を持たずに引ける（フォルダの表から）
interface SheetQuestion {
  work: WorkKey
  title: string
}
// フォルダの表の 1 行 folder がバインダなら、その名前
const binderTitle = (folder: { folderRole: string; title?: string } | undefined): string | undefined =>
  folder?.folderRole === "binder" ? (folder.title ?? "") : undefined
// 1 件を区切りの字でつないだ文字列にして選ぶ（文字だけの並びなので、浅く比べて描き直しを決められる）
const SEP = "\u0000"
export function useSheetQuestions(sheets: readonly SheetOrReceipt[]): ReadonlyMap<string, SheetQuestion> {
  const lines = useMatomezuState(
    useShallow(s =>
      sheets.flatMap(sheet => {
        const title = isAnswerReceipt(sheet) ? sheet.title : binderTitle(s.folders[sheet.binder])
        if (title === undefined) return []
        const work = workerBookWorkOf(s.folders, sheet.book)
        return work ? [[sheet.id, work.subject, work.id, title].join(SEP)] : []
      }),
    ),
  )
  return useMemo(() => {
    const out = new Map<string, SheetQuestion>()
    for (const line of lines) {
      const [sheet = "", subject = "", id = "", title = ""] = line.split(SEP)
      out.set(sheet, { work: { subject, id }, title })
    }
    return out
  }, [lines])
}
