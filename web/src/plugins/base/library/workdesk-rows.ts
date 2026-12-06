// 作業机とその下の行: 書庫の画面が、ワークルームのフォルダの下に映す作業机（participant/workdesks.ts）と、その下のワーカーブックとその中の物の行。
// 行はフォルダの行を持たないので、行の id は作業机ごとに作る（同じ実のブックが 2 つの作業机に映る事があるため）: 作業机は workdesk/<ワークルーム>、
// ワーカーブックは workdesk/<ワークルーム>/book、その中の物は workdesk/<ワークルーム>/e/<実の id>。作業中に下に映すワークルーム自身のブックは
// workdesk/<ワークルーム>/own、その中の物は workdesk/<ワークルーム>/o/<実の id>。管理者の作業机の下に映す管理者のブックは workdesk/<ワークルーム>/admin、
// その中の物は workdesk/<ワークルーム>/a/<実の id>。実の id は uuid なので、workdesk/ で始まらない。
// 行の id から実の id へ直すのは realOf だけが行う。行の id は書庫の表に当たらないので、行のまま掴む・落とす・名前を変える・ゴミ箱に入れるなどを問うても、
// 扱う物が無いと答える（作業机とその下の行は、掴めず、落とす先にならず、メニューに出ない。行の id のまま、アクションに渡さない）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Folders } from "../../../core/folders"
import { type Kept, sameParts } from "../../../core/folders-books"
import { foldersOver, systemFolderOf } from "../../../core/folders-tree"
import { readerOf, sourceOf } from "../../../core/record-source"
import type { Records } from "../../../core/records"
import { type Workdesk, workdesksOf, workdesksReadsOf } from "../participant/workdesks"
import { WORKROOMS } from "./system-folders"

const PREFIX = "workdesk/"
const BOOK = "/book"
const IN = "/e/"
const OWN = "/own"
const OWN_IN = "/o/"
const ADMIN = "/admin"
const ADMIN_IN = "/a/"

export const NO_DESKS: readonly Workdesk[] = []

// 出した作業机の覚え: レコードごとに、出した元の機能台帳と書庫の表（書庫の行ごとに同じ状態から出すので、元が同じなら出し直さない）
const desksKept = new WeakMap<Records, Kept<readonly Workdesk[]>>()

// 持っているレコード records と書庫の表 folders から出す作業机（読むのは workdesksReadsOf の種類だけ）
export function workdesksIn(catalog: CoreCatalog, s: { records: Records; folders: Folders }): readonly Workdesk[] {
  const parts = [catalog, s.folders]
  const kept = desksKept.get(s.records)
  if (kept && sameParts(kept.parts, parts)) return kept.made
  const made = workdesksOf(catalog, readerOf(catalog, sourceOf(s.records), workdesksReadsOf(catalog)), s.folders)
  desksKept.set(s.records, { parts, made })
  return made
}

// 作業机の下のブックのどれか: ワーカーブック（work）か、作業中に下に映すワークルーム自身のブック（own）か、管理者の作業机の下に映す管理者のブック（admin）
export type DeskBook = "work" | "own" | "admin"

const BOOK_TAILS: Readonly<Record<DeskBook, { book: string; in: string }>> = {
  work: { book: BOOK, in: IN },
  own: { book: OWN, in: OWN_IN },
  admin: { book: ADMIN, in: ADMIN_IN },
}

export const deskRowId = (room: string): string => `${PREFIX}${encodeURIComponent(room)}`
export const deskBookRowId = (room: string, which: DeskBook = "work"): string =>
  `${deskRowId(room)}${BOOK_TAILS[which].book}`
export const deskEntryRowId = (room: string, real: string, which: DeskBook = "work"): string =>
  `${deskRowId(room)}${BOOK_TAILS[which].in}${real}`

// 作業机 desk の、which のブックの実の id（まだ無い・映さなければ undefined）
const deskBookOf = (desk: Workdesk, which: DeskBook): string | undefined =>
  which === "own" ? desk.own : which === "admin" ? desk.admin : desk.book

// 行の id が作業机とその下の行か（作業机が今在るかは問わない）
export const isDeskRow = (id: string): boolean => id.startsWith(PREFIX)

// 作業机とその下の行 id が指す所: 作業机（desk）・作業机の下のブック（book。which はどちらのブックか。実のブックがまだ無ければ real が undefined）・
// そのブックの中の物（entry。実の id real）。作業机とその下の行でなければ undefined。
// 作業机が今無い・中の物が今のそのブックに無ければ、残っている一番近い上の行（作業机も無ければ GONE。ワークルーム自身のブックを今映さなければ作業机）
export type DeskPlace =
  | { at: "desk"; desk: Workdesk; id: string }
  | { at: "book"; desk: Workdesk; id: string; which: DeskBook; real: string | undefined }
  | { at: "entry"; desk: Workdesk; id: string; which: DeskBook; real: string }
export const GONE = "gone"

export function deskPlaceOf(
  desks: readonly Workdesk[],
  folders: Folders,
  id: string,
): DeskPlace | typeof GONE | undefined {
  if (!isDeskRow(id)) return undefined
  const rest = id.slice(PREFIX.length)
  const cut = rest.search(/\/(book$|own$|admin$|e\/|o\/|a\/)/)
  const room = decodeURIComponent(cut < 0 ? rest : rest.slice(0, cut))
  const desk = desks.find(d => d.room === room)
  if (!desk) return GONE
  const atDesk = { at: "desk" as const, desk, id: deskRowId(room) }
  if (cut < 0) return atDesk
  const tail = rest.slice(cut)
  const which = (Object.keys(BOOK_TAILS) as DeskBook[]).find(
    w => tail === BOOK_TAILS[w].book || tail.startsWith(BOOK_TAILS[w].in),
  ) as DeskBook
  const book = deskBookOf(desk, which)
  // ワークルーム自身のブック・管理者のブックを今映さない（作業が終わった・管理者でなくなった）なら、作業机の行
  if (which !== "work" && book === undefined) return atDesk
  const atBook = { at: "book" as const, desk, id: deskBookRowId(room, which), which, real: book }
  if (tail === BOOK_TAILS[which].book) return atBook
  const real = tail.slice(BOOK_TAILS[which].in.length)
  if (book === undefined) return atBook
  // 今のそのブックの中に無ければ（作業が変わった・消えた）、そのブックの行
  return foldersOver(folders, real).some(f => f.id === book) ? { at: "entry", desk, id, which, real } : atBook
}

// 行 id の実の id（ワーカーブックと中の物は実の物の id。作業机・実のブックがまだ無いワーカーブック・作業机とその下の行でない id は、そのまま id を返す）
export function realOf(desks: readonly Workdesk[], folders: Folders, id: string): string {
  const place = deskPlaceOf(desks, folders, id)
  if (place === undefined || place === GONE || place.at === "desk") return id
  return place.real ?? id
}

// 実の id real の物を下に映している作業机の行の id（作業机の下のブックか、その中の物。どの作業机も映していなければ undefined）
export function deskRowOfReal(desks: readonly Workdesk[], folders: Folders, real: string): string | undefined {
  const over = foldersOver(folders, real)
  for (const desk of desks)
    for (const which of Object.keys(BOOK_TAILS) as DeskBook[]) {
      const book = deskBookOf(desk, which)
      if (book === undefined) continue
      if (book === real) return deskBookRowId(desk.room, which)
      if (over.some(f => f.id === book)) return deskEntryRowId(desk.room, real, which)
    }
  return undefined
}

// ワークルームのフォルダの id（書庫の表に無ければ undefined）
export const workroomsFolderOf = (folders: Folders): string | undefined =>
  Object.values(folders).find(f => systemFolderOf(f) === WORKROOMS.id)?.id

// 作業机とその下の行の、パンくずの id の列のうち、ワークルームのフォルダより下の物（作業机から、行そのものまで）
export function deskPathOf(folders: Folders, place: DeskPlace): string[] {
  const room = place.desk.room
  if (place.at === "desk") return [place.id]
  if (place.at === "book") return [deskRowId(room), place.id]
  // 実の物からブックまでの間のバインダ（近い順）を、上から並べる
  const over = foldersOver(folders, place.real)
  const book = deskBookOf(place.desk, place.which)
  const inBook = over
    .slice(
      0,
      over.findIndex(f => f.id === book),
    )
    .reverse()
  return [
    deskRowId(room),
    deskBookRowId(room, place.which),
    ...inBook.map(f => deskEntryRowId(room, f.id, place.which)),
    place.id,
  ]
}

// 作る先を決めるときの、開いている行 opened の代わり: 作業机とその下の行なら、ワークルームのフォルダ（そこには作れないので、作る物は認可ステップに止められる）。ほかは opened
export const createdIn = (folders: Folders, opened: string): string =>
  isDeskRow(opened) ? (workroomsFolderOf(folders) ?? opened) : opened

// 作業机とその下の行の名前（パンくず）: 作業机はワークルームの名前、ワーカーブックは実のブックの名前（まだ無ければ作業の名前。ワークルーム自身のブックは在る物だけ映す）。
// 作業机とその下の行でなければ undefined
export function deskTitleOf(
  desks: readonly Workdesk[],
  folders: Folders,
  id: string,
  titleOfReal: (real: string) => string | undefined,
): string | undefined {
  const place = deskPlaceOf(desks, folders, id)
  if (place === undefined || place === GONE) return undefined
  if (place.at === "desk") return place.desk.title
  if (place.at === "book") return (place.real && titleOfReal(place.real)) || place.desk.bookTitle
  return titleOfReal(place.real)
}
