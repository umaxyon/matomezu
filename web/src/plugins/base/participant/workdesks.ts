// 作業机: 書庫の画面が、ワークルームのフォルダの下に映す、今参加者がいるワークルームごとの行。その下にワーカーブック（workerBookOf が引く、tickets-history の中の実のブック）を映し、
// 作業中なら、その下にワークルーム自身のブック（在れば）も映す。
// データには書かない（書庫の画面が、ワークルームと参加者のレコードと書庫の表から出す）
import type { CoreCatalog } from "../../../core/core-catalog"
import { backyardEntryOf } from "../../../core/entries"
import type { Folders, Pages } from "../../../core/folders"
import type { RecordReader } from "../../../core/record-source"
import type { Records } from "../../../core/records"
import type { Bird } from "../birds"
import { originalPalette } from "../birds/colors"
import { TICKETS_HISTORY } from "../library/backyards"
import { ADMIN_MARK, PARTICIPANT, type Workroom } from "."
import { workerBookIn } from "./my-workdesk"
import { adminRoomOf } from "./rows"
import { foundWorkerBookOf, NO_WORKER_BOOK, workerBookReadsOf } from "./worker-book"
import { WORKROOM, workroomIn } from "./workroom"
import { isWorkroomPage } from "./workroom-pages"

// 作業机 1 つ: ワークルーム room の id・名前 title・鳥 bird と配色 palette、ワーカーブックの名前 bookTitle と、実のブックの id book（まだ無ければ undefined）、
// 作業中なら、ワークルーム自身のブックの id own（作業中でないか、まだ無ければ undefined。そのときワーカーブックがワークルーム自身のブック）
export interface Workdesk {
  room: string
  title: string
  bird: Bird
  palette: string
  bookTitle: string
  book: string | undefined
  own: string | undefined
}

// 作業机を出すのに読むレコードの種類（ワーカーブックを引くのに読む物と、参加者・管理者の印）
export const workdesksReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...workerBookReadsOf(catalog), PARTICIPANT.id, ADMIN_MARK.id]),
]

// 作業机（管理者のワークルームが先、ほかは参加者を受け入れた順。同じ時刻ならワークルームの id の順）。
// read は workdesksReadsOf の種類を読める読み口、folders は書庫の表（ワーカーブックの実のブックを引く）。
// 同じ作業を 2 つのワークルームが今の作業にしていれば、同じ実のブックが 2 つの作業机に映る
export function workdesksOf(catalog: CoreCatalog, read: RecordReader, folders: Folders): readonly Workdesk[] {
  const joined = read
    .find(PARTICIPANT.id, [{ key: "state", eq: "joined" }])
    .flatMap(r => {
      const p = PARTICIPANT.record.safeParse(r)
      return p.success && p.data.workroom !== undefined ? [{ room: p.data.workroom, at: p.data.joinedAt ?? "" }] : []
    })
    .sort((a, b) => a.at.localeCompare(b.at) || a.room.localeCompare(b.room))
  const rooms = joined.flatMap(({ room }): Workroom[] => {
    const r = workroomIn(read, room)
    return r ? [r] : []
  })
  const admin = adminRoomOf(read.record(ADMIN_MARK.id, "admin") as { workroom: string } | undefined, rooms)
  const ordered = [...rooms.filter(r => r.id === admin), ...rooms.filter(r => r.id !== admin)]
  return [...new Map(ordered.map(r => [r.id, r])).values()].map(room => {
    const { title, found, own } = workerBookIn(catalog, read, folders, room.id)
    return {
      room: room.id,
      title: room.name,
      bird: room.bird,
      palette: room.palette ?? originalPalette(room.bird),
      bookTitle: title,
      book: found === NO_WORKER_BOOK ? undefined : found.book,
      own,
    }
  })
}

// ワークルーム room 自身のワーカーブック（tickets-history の中の、workKey がそのワークルームのブック）の中の消える物: タイプが名乗ってブックにいつも置くページ
// （workroomPages）に結び付くレコード（対象の定義の boundEntry。ノートの行など）の数 lines と、ほかのページの数 pages（ブックが無ければどちらも 0）。
// ワークルームを消す・引き継がずに入り直すと、このブックは完全に消える
export interface OwnBookContents {
  lines: number
  pages: number
}

export function ownBookContentsOf(
  catalog: CoreCatalog,
  s: { folders: Folders; pages: Pages; records: Records },
  room: string,
): OwnBookContents {
  const found = foundWorkerBookOf(s.folders, { subject: WORKROOM.id, id: room })
  if (found === NO_WORKER_BOOK) return { lines: 0, pages: 0 }
  const kept = new Set(
    found.pages.filter(id => {
      const page = s.pages[id] as Readonly<Record<string, unknown>> | undefined
      const type = page && catalog.pageTypes.get(page.type as string)
      return !!page && !!type?.workroomPages?.some(w => isWorkroomPage(page, type.id, w.fields))
    }),
  )
  let lines = 0
  for (const subject of catalog.subjects.values()) {
    const key = subject.boundEntry
    if (key === undefined) continue
    for (const r of Object.values(s.records[subject.id] ?? {}))
      if (kept.has((r as Readonly<Record<string, unknown>>)[key] as string)) lines++
  }
  return { lines, pages: found.pages.length - kept.size }
}

// ブック book を今の作業にしているワークルームの鳥（ブックスクリーンの下の行のタイトルの頭に出す）: ワークルーム自身のワーカーブックなら、そのワークルーム
// （参加者がいなくても、ワークルームのレコード rooms から）。ほかのワーカーブックなら、それを映している作業机 desks のワークルーム（desks の順）。
// ワーカーブックでなければ空
export type WorkerBird = Pick<Workdesk, "room" | "title" | "bird" | "palette">

export function workerBirdsOf(
  folders: Folders,
  book: string,
  desks: readonly Workdesk[],
  rooms: readonly Workroom[],
): readonly WorkerBird[] {
  const key = backyardEntryOf(folders, book)
  if (key?.backyard !== TICKETS_HISTORY.id || key.workKey === undefined) return []
  if (key.workKey.subject !== WORKROOM.id) return desks.filter(d => d.book === book)
  const room = rooms.find(r => r.id === key.workKey?.id)
  return room === undefined
    ? []
    : [{ room: room.id, title: room.name, bird: room.bird, palette: room.palette ?? originalPalette(room.bird) }]
}
