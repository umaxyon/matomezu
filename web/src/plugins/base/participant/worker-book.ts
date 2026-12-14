// ワーカーブック: ワークルームの作業の資料のブック（tickets-history の中の 1 冊）を引く workKey と名前（書ける者を決める認可ステップは worker-book-permission.ts）。
// 作業中なら、取り組んでいる物（workroomWork が答えるレコード。チケットなど）の物。空きか、答える種類が無ければ、ワークルーム自身の物

import type { CoreCatalog } from "../../../core/core-catalog"
import { backyardBookOf, backyardEntryOf, rowsWithin } from "../../../core/entries"
import { type Folders, sameWorkKey, type WorkKey } from "../../../core/folders"
import type { RecordReader } from "../../../core/record-source"
import { parsedRecord } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { TICKETS_HISTORY } from "../library/backyards"
import { workRecordNameOf, workRecordNameReadsOf, workroomWorkIn, workroomWorkReadsOf } from "./activity"
import { WORKROOM } from "./workroom"

// 機能台帳 catalog で、ワーカーブックを引くのに読む種類（ワークルームの作業を答える種類と作業のレコードの名前を引く種類が読む物と、ワークルーム）
export const workerBookReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...workroomWorkReadsOf(catalog), ...workRecordNameReadsOf(catalog), WORKROOM.id]),
]

// 種類 subject の作業のレコードが、ワーカーブックを持てるか（ワークルームの作業を答える種類が workroomWorkSubjects に書き、workClosed を持つ）
const ownsWorkerBook = (catalog: CoreCatalog, subject: string): boolean =>
  !!catalog.subjects.get(subject)?.workClosed &&
  [...catalog.subjects.values()].some(
    s => s.workroomWork && (s.workroomWorkSubjects as readonly string[] | undefined)?.includes(subject),
  )

// ブック book がワーカーブック（tickets-history に直に在る）なら、その作業のレコードの workKey（ワーカーブックでなければ undefined）
export function workerBookWorkOf(folders: Folders, book: string): WorkKey | undefined {
  const entry = backyardEntryOf(folders, book)
  return entry?.backyard === TICKETS_HISTORY.id ? entry.workKey : undefined
}

// ブック book がワーカーブックなら、それを今のワーカーブックにしているワークルーム（ワークルーム自身の物はそのワークルーム、作業の物はその作業に取り組んでいるワークルーム。
// 無いか、ワーカーブックでなければ undefined）。read は workerBookReadsOf の種類を読める読み口
export function workroomOfWorkerBook(
  catalog: CoreCatalog,
  read: RecordReader,
  folders: Folders,
  book: string,
): string | undefined {
  const key = workerBookWorkOf(folders, book)
  if (key === undefined) return undefined
  if (key.subject === WORKROOM.id) return key.id
  const rooms = read.find(WORKROOM.id, []).flatMap(r => {
    const room = parsedRecord(WORKROOM, r)
    return room === NO_RECORD ? [] : [room.id]
  })
  return rooms.find(room => sameWorkKey(workerBookOf(catalog, read, room).workKey, key))
}

// ワークルーム workroom のワーカーブックの workKey と名前 title（作業のレコードの短く呼ぶ名前。引けなければレコードの id。ワークルーム自身の物はワークルームの名前で、レコードが無ければ id）。
// read は workerBookReadsOf の種類を読める読み口
export function workerBookOf(
  catalog: CoreCatalog,
  read: RecordReader,
  workroom: string,
): { workKey: WorkKey; title: string } {
  const work = workroomWorkIn(catalog, read, workroom)
  const workKey =
    work !== "unknown" && work.kind === "working" && ownsWorkerBook(catalog, work.key.subject)
      ? work.key
      : { subject: WORKROOM.id, id: workroom }
  return { workKey, title: workerBookTitleOf(catalog, read, workKey) }
}

// workKey が key のワーカーブックの名前（ワークルームならその名前、作業のレコードなら短く呼ぶ名前。引けなければ id）
export function workerBookTitleOf(catalog: CoreCatalog, read: RecordReader, key: WorkKey): string {
  if (key.subject === WORKROOM.id) {
    const room = read.record(WORKROOM.id, key.id) as { name?: unknown }
    return typeof room?.name === "string" ? room.name : key.id
  }
  return workRecordNameOf(catalog, read, key)?.label ?? key.id
}

// ワーカーブックがまだ無い（作業のブックは初めてページを足すときに作る。ワークルーム自身のブックは、ワークルームを作ったときに、名乗ったページを入れて作る）
export const NO_WORKER_BOOK = "no-worker-book"

// 在るワーカーブック: 実のブックの id book と、その中のページの id pages（バインダの中も。並びの順）
export interface FoundWorkerBook {
  book: string
  pages: readonly string[]
}

// 書庫の表 folders で、workKey が key のワーカーブック（tickets-history の中の実のブック）
export function foundWorkerBookOf(folders: Folders, key: WorkKey): FoundWorkerBook | typeof NO_WORKER_BOOK {
  const book = backyardBookOf({ folders }, TICKETS_HISTORY.id, key)
  return book === undefined ? NO_WORKER_BOOK : { book, pages: rowsWithin(folders, book).pages }
}

// ワークルーム room のワーカーブックで、ページの在る物（今の作業の物、そこにページが無ければワークルーム自身の物。どちらにも無ければ NO_WORKER_BOOK）。
// 書庫の表 folders と、レコードを読む read（workerBookReadsOf の種類）で引く
export function workerBookWithPagesOf(
  catalog: CoreCatalog,
  read: RecordReader,
  folders: Folders,
  room: string,
): FoundWorkerBook | typeof NO_WORKER_BOOK {
  const keys = [workerBookOf(catalog, read, room).workKey, { subject: WORKROOM.id, id: room }]
  for (const key of keys) {
    const found = foundWorkerBookOf(folders, key)
    if (found !== NO_WORKER_BOOK && found.pages.length > 0) return found
  }
  return NO_WORKER_BOOK
}
