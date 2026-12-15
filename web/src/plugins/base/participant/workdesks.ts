// 作業机: 書庫の画面が、ワークルームのフォルダの下に映す、今参加者がいるワークルームごとの行。その下にワーカーブック（workerBookOf が引く、tickets-history の中の実のブック）を映し、
// 作業中なら、その下にワークルーム自身のブック（在れば）も、管理者のワークルームなら、その下に管理者のブック（在れば）も映す。
// データには書かない（書庫の画面が、ワークルームと参加者のレコードと書庫の表から出す）
import type { MessageKey } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { PageTypeDef } from "../../../core/def/page-type"
import type { Folders, Pages } from "../../../core/folders"
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD, type Records } from "../../../core/records"
import type { Bird } from "../birds"
import { originalPalette } from "../birds"
import { recordIn } from "../utils/record-in"
import { ADMIN_MARK, ADMIN_MARK_ID, PARTICIPANT, type Workroom } from "."
import { adminBookIn } from "./admin-book"
import { workerBookIn } from "./my-workdesk"
import { adminRoomOf } from "./rows"
import { foundWorkerBookOf, NO_WORKER_BOOK, workerBookReadsOf, workerBookWorkOf } from "./worker-book"
import { WORKROOM, workroomIn } from "./workroom"

// 作業机 1 つ: ワークルーム room の id・名前 title・鳥 bird と配色 palette、ワーカーブックの名前 bookTitle と、実のブックの id book（まだ無ければ undefined）、
// 作業中なら、ワークルーム自身のブックの id own（作業中でないか、まだ無ければ undefined。そのときワーカーブックがワークルーム自身のブック）、
// 管理者のワークルームなら、管理者のブックの id admin（ほかと、まだ無ければ undefined）
export interface Workdesk {
  room: string
  title: string
  bird: Bird
  palette: string
  bookTitle: string
  book: string | undefined
  own: string | undefined
  admin: string | undefined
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
    return r === NO_RECORD ? [] : [r]
  })
  const mark = recordIn(read, ADMIN_MARK, ADMIN_MARK_ID)
  const admin = adminRoomOf(mark === NO_RECORD ? undefined : mark)
  const ordered = [...rooms.filter(r => r.id === admin), ...rooms.filter(r => r.id !== admin)]
  const adminBook = admin === undefined ? undefined : adminBookIn(folders)
  return [...new Map(ordered.map(r => [r.id, r])).values()].map(room => {
    const { title, found, own } = workerBookIn(catalog, read, folders, room.id)
    return {
      room: room.id,
      title: room.name,
      bird: room.bird,
      palette: room.palette ?? originalPalette(catalog, room.bird),
      bookTitle: title,
      book: found === NO_WORKER_BOOK ? undefined : found.book,
      own,
      admin: room.id === admin ? adminBook : undefined,
    }
  })
}

// ワークルーム room 自身のワーカーブック（tickets-history の中の、workKey がそのワークルームのブック）の中の消える物: タイプが名乗ってブックにいつも置くページ
// （workroomPages）に結び付くレコード（対象の定義の boundEntry。ノートの行など）の、そのタイプが名乗った名前（workroomPageLines。無ければレコードの種類の名前）
// ごとの数 lines（名前を名乗ったタイプのページが在れば、0 でも出す。名前の初めて出た順）と、ほかのページの数 pages（ブックが無ければ、どちらも無い）。ワークルームを消す・引き継がずに入り直すと、このブックは完全に消える
export interface OwnBookContents {
  lines: readonly { name: MessageKey; count: number }[]
  pages: number
}

export function ownBookContentsOf(
  catalog: CoreCatalog,
  s: { folders: Folders; pages: Pages; records: Records },
  room: string,
): OwnBookContents {
  const found = foundWorkerBookOf(s.folders, { subject: WORKROOM.id, id: room })
  if (found === NO_WORKER_BOOK) return { lines: [], pages: 0 }
  // いつも置くページの id と、そのページのタイプ。画面が中身を持たないページはページメタだけで、見分けるフィールドを読めないので、タイプで見分ける
  // （名乗ったタイプのページは base だけが足すので、ワークルーム自身のワーカーブックの中の物は、名乗ったページ）
  const kept = new Map<string, PageTypeDef>()
  const counts = new Map<MessageKey, number>()
  for (const id of found.pages) {
    const type = catalog.pageTypes.get(s.pages[id]?.type as string)
    if (!type?.workroomPages?.length) continue
    kept.set(id, type)
    if (type.workroomPageLines !== undefined && !counts.has(type.workroomPageLines))
      counts.set(type.workroomPageLines, 0)
  }
  for (const subject of catalog.subjects.values()) {
    const key = subject.boundEntry
    if (key === undefined) continue
    for (const r of Object.values(s.records[subject.id] ?? {})) {
      const type = kept.get((r as Readonly<Record<string, unknown>>)[key] as string)
      if (type === undefined) continue
      const name = type.workroomPageLines ?? subject.title
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  return { lines: [...counts].map(([name, count]) => ({ name, count })), pages: found.pages.length - kept.size }
}

// 消える物 ownBookContentsOf を、名前と数を交互に並べ最後にページの数を置いた平らな並びにした物（画面が描き直すかを、並びの中身で比べるため）
export function ownBookContentsFlatOf(
  catalog: CoreCatalog,
  s: { folders: Folders; pages: Pages; records: Records },
  room: string,
): readonly (MessageKey | number)[] {
  const c = ownBookContentsOf(catalog, s, room)
  return [...c.lines.flatMap(l => [l.name, l.count]), c.pages]
}

// 平らな並び flat（ownBookContentsFlatOf）から戻した消える物（どの数も 0 なら、消える物が無いので undefined）
export function ownBookContentsFrom(flat: readonly (MessageKey | number)[]): OwnBookContents | undefined {
  const pages = flat[flat.length - 1] as number
  const lines: { name: MessageKey; count: number }[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) lines.push({ name: flat[i] as MessageKey, count: flat[i + 1] as number })
  return pages > 0 || lines.some(l => l.count > 0) ? { lines, pages } : undefined
}

// ブック book を今の作業にしているワークルームの鳥（ブックスクリーンの下の行のタイトルの頭に出す）: ワークルーム自身のワーカーブックなら、そのワークルーム
// （参加者がいなくても、ワークルームのレコード rooms から）。ほかのワーカーブックなら、それを映している作業机 desks のワークルーム（desks の順）。
// ワーカーブックでなければ空
export type WorkerBird = Pick<Workdesk, "room" | "title" | "bird" | "palette">

export function workerBirdsOf(
  catalog: Pick<CoreCatalog, "enumValues" | "enums">,
  folders: Folders,
  book: string,
  desks: readonly Workdesk[],
  rooms: readonly Workroom[],
): readonly WorkerBird[] {
  const work = workerBookWorkOf(folders, book)
  if (work === undefined) return []
  if (work.subject !== WORKROOM.id) return desks.filter(d => d.book === book)
  const room = rooms.find(r => r.id === work.id)
  return room === undefined
    ? []
    : [
        {
          room: room.id,
          title: room.name,
          bird: room.bird,
          palette: room.palette ?? originalPalette(catalog, room.bird),
        },
      ]
}
