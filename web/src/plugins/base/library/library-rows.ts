// 書庫の画面が描く物を、書庫の表（ページの行とフォルダの行）から出す: フォルダの直下の行・ゴミ箱の行・読めない物の行。ツリーは library/tree.ts、行を開いたときの行き先は library/open-target.ts、参照エントリを置くために選ぶ間は library/choosing.ts

import { type EntryKind, placeOf } from "../../../core/entries"
import { type Naming, rowTitle, titleOf } from "../../../core/entry-titles"
import {
  type AnyEntryRef,
  BROKEN,
  backyardIdOf,
  type Folders,
  HOME_ID,
  type Library,
  type MovedCode,
  TRASH_ID,
  type TrashRef,
  UNREADABLE_ID,
  type UnreadableRef,
} from "../../../core/folders"
import { foldersOver, isAbsent, systemFolderOf } from "../../../core/folders-tree"
import type { UnreadableItem } from "../../../core/folders-unreadable"
import type { MovedIfOff } from "../../../core/library-settle"
import { bookLineupOf } from "../../../core/references"
import type { ReferenceEntry } from "../../../core/schema/book"
import type { Workdesk } from "../participant/workdesks"
import { entriesIn } from "../utils/entries-in"
import { referenceLook } from "../utils/reference-look"
import { restoreTargetOf } from "./entries"
import { trashRefsOf } from "./moves"
import { childRowsOf, type ShownRow } from "./shown-row-defs"
import { type LibraryShown, shownBackyardUnder } from "./shown-rows"
import { WORKROOMS } from "./system-folders"
import { type DeskPlace, deskBookRowId, deskEntryRowId, deskPlaceOf, deskRowId, GONE } from "./workdesk-rows"

// 行 1 つ（描くのに要る物だけ）。title は名前（名前の無い物は NO_TITLE）、type はページのタイプの id（バインダなら入れるページのタイプ。無ければ NO_TYPE）、
// readable は読めるか（表に無い物は false）。参照エントリの行（kind が reference。ブックの中身にだけ出る）は、id が参照エントリの id、名前とタイプが指す先の物
// （指す先の行が無ければ NO_TITLE）。映す行（kind が record。システムフォルダの下に映す。shown-row-defs.ts）は、id が持ち主の決めた行の id
export type RowKind = EntryKind | "reference" | "shownRow"
export interface LibraryRow {
  kind: RowKind
  id: string
  title: string
  type: string
  readable: boolean
  locked: boolean // ロック中のページかブック
  systemFolder?: string // システムフォルダの定義の id
  referenceBinder?: true // バインダを指す参照エントリの行
  desk?: { bird: string; palette: string } // 作業机の行: そのワークルームの鳥と配色
  adminBook?: true // ワークルームのフォルダの直下に映した管理者のブックの行
  nothingIn?: true // 作業机の下の、中に出す物も開く物も無い行（実のブックがまだ無いワーカーブック）。薄くしない
  childRows?: true // 子の行を持つ映す行（ツリーで開ける。中へは入らない。ブックの絵で描く）
  points?: EntryKind // 実のエントリを指す映す行: 指す物の種類（その種類の絵で描く）
  away?: true // 実のエントリを指す映す行で、指す物がゴミ箱・読めない物のフォルダの中か、隠した物（薄く描く）
}
export const NO_TITLE = ""
export const NO_TYPE = ""

const NO_ROWS: readonly LibraryRow[] = []

// 並びのエントリ r の行（名前は naming で引く）
export function rowOf(library: Library, r: AnyEntryRef, naming: Naming): LibraryRow {
  const { pages, folders } = library
  const title = titleOf(library, r.kind, r.id, naming) ?? NO_TITLE
  if (r.kind === "page") {
    const page = pages[r.id]
    return {
      kind: "page",
      id: r.id,
      title,
      type: page?.type ?? NO_TYPE,
      readable: page !== undefined,
      locked: page?.locked === true,
    }
  }
  const row = folders[r.id]
  const systemFolder = systemFolderOf(row)
  return {
    kind: r.kind,
    id: r.id,
    title,
    type: row?.folderRole === "binder" ? row.pageType : NO_TYPE,
    readable: row !== undefined,
    locked: row?.folderRole === "book" && row.locked === true,
    ...(systemFolder === undefined ? {} : { systemFolder }),
  }
}

// ブックの並びの参照エントリ r の行
function referenceRowOf(library: Library, r: ReferenceEntry): LibraryRow {
  const look = referenceLook(library, r)
  return {
    kind: "reference",
    id: r.id,
    title: look?.title ?? NO_TITLE,
    type: look?.type ?? NO_TYPE,
    readable: true,
    locked: false,
    ...(look?.kind === "binder" ? { referenceBinder: true } : {}),
  }
}

// フォルダ folder（書庫ホーム・ゴミ箱・フォルダ・ブック・バインダ。作業机とその下の行も）の直下の行（並びの順。フォルダが無ければ空）。
// ワークルームのフォルダの直下は、作業机（shown.desks）と、作業机が映さない管理者のブック（shown.backyards）。バックヤードを映すシステムフォルダの直下は、そのバックヤードの中のブック（shown.backyards）
export function rowsIn(library: Library, folder: string, naming: Naming, shown: LibraryShown): readonly LibraryRow[] {
  const under = childrenOf(library.folders, folder, shown)
  if (under === undefined) {
    const lineup = bookLineupOf(library.folders, folder)
    if (lineup.some(r => r.kind === "reference"))
      return lineup.map(r => (r.kind === "reference" ? referenceRowOf(library, r) : rowOf(library, r, naming)))
    const entries = entriesIn(library.folders, folder)
    return entries.length === 0 ? NO_ROWS : entries.map(r => rowOf(library, r, naming))
  }
  return under.length === 0 ? NO_ROWS : under.map(c => c.row(library, naming))
}

// 作業机とその下の行・映したバックヤードの中のブック・映す行 1 つ: id と種類と、中へ入れるか holds、描く行 row
interface DeskChild {
  id: string
  kind: RowKind
  holds: boolean
  childRows?: true // 子の行を持つ映す行
  row(library: Library, naming: Naming): LibraryRow
}

// フォルダ folder の直下の、映す物の行（ワークルームのフォルダなら作業机、作業机とその下の行なら、その下の行、
// バックヤードを映すシステムフォルダなら、そのバックヤードの中のブックを実の id のまま、行を映すシステムフォルダなら、その行）。ほかのフォルダなら undefined
export function childrenOf(folders: Folders, folder: string, shown: LibraryShown): readonly DeskChild[] | undefined {
  // 子の行を持つ映す行なら、その子の行
  const nested = childRowsOf(shown.rows, folder)
  if (nested !== undefined) return nested.map(shownRowChild)
  // 書庫ホームの直下には、出さないシステムフォルダ（shown.hiddenFromVisitors）を並べない
  if (folder === HOME_ID && shown.hiddenFromVisitors.size > 0)
    return entriesIn(folders, HOME_ID)
      .filter(r => !shown.hiddenFromVisitors.has(systemFolderOf(folders[r.id]) ?? ""))
      .map(r => shownChild(folders, r))
  const { desks } = shown
  const mark = systemFolderOf(folders[folder])
  const yard = shownBackyardUnder(shown, folders[folder])
  const yardChildren =
    yard === undefined
      ? []
      : entriesIn(folders, backyardIdOf(yard))
          .filter(r => folders[r.id] !== undefined)
          .map(r => shownChild(folders, r))
  const shownRows = mark === undefined ? undefined : shown.rows.get(mark)
  const shownRowChildren = shownRows === undefined ? [] : shownRows.map(shownRowChild)
  // ワークルームのフォルダの直下に映すのは、管理者のブックだけ
  if (mark === WORKROOMS.id) return [...desks.map(deskChild), ...yardChildren.map(asAdminBook), ...shownRowChildren]
  if (yard !== undefined || shownRows !== undefined) return [...yardChildren, ...shownRowChildren]
  const place = deskPlaceOf(desks, folders, folder)
  if (place === undefined) return undefined
  if (place === GONE) return []
  if (place.at === "desk")
    return [
      bookChild(place.desk),
      ...(place.desk.own ? [shownBookChild(place.desk, place.desk.own, "own")] : []),
      ...(place.desk.admin ? [shownBookChild(place.desk, place.desk.admin, "admin")] : []),
    ]
  const real = place.real
  if (real === undefined || place.id !== folder) return []
  return entriesIn(folders, real).map(r => ({
    id: deskEntryRowId(place.desk.room, r.id, place.which),
    kind: r.kind,
    holds: r.kind !== "page" && folders[r.id] !== undefined,
    row: (library, naming) => ({
      ...rowOf(library, r, naming),
      id: deskEntryRowId(place.desk.room, r.id, place.which),
    }),
  }))
}

// 行 child を、ワークルームのフォルダの直下に映した管理者のブックの行にした物
const asAdminBook = (child: DeskChild): DeskChild => ({
  ...child,
  row: (library, naming) => ({ ...child.row(library, naming), adminBook: true }),
})

// 映したバックヤードの中の物 r の行（実の id のまま。表に行の無い物は中へ入れない）
const shownChild = (folders: Folders, r: AnyEntryRef): DeskChild => ({
  id: r.id,
  kind: r.kind,
  holds: r.kind !== "page" && folders[r.id] !== undefined,
  row: (library, naming) => rowOf(library, r, naming),
})

// 映す行 r（中へ入れない。子の行があればツリーで開け、ブックの絵で描く。なければ、タイプのページの絵か、タイプに依らないページの絵で描く）。
// 実のエントリを指す行は、名前と絵をその物から出す（entryRowChild）
const shownRowChild = (r: ShownRow): DeskChild =>
  r.entry === undefined ? plainRowChild(r) : entryRowChild(r.id, r.entry)

const plainRowChild = (r: ShownRow): DeskChild => ({
  id: r.id,
  kind: "shownRow",
  holds: false,
  ...(r.rows === undefined ? {} : { childRows: true as const }),
  row: () => ({
    kind: "shownRow",
    id: r.id,
    title: r.title,
    type: r.type ?? NO_TYPE,
    readable: true,
    locked: false,
    ...(r.rows === undefined ? {} : { childRows: true as const }),
  }),
})

// 実のエントリ entry を指す映す行 id（中へ入れない）: 名前と絵はその物の行のもの。表に無い物は読めない行、ゴミ箱・読めない物のフォルダの中や隠した物は薄い行（away）
const entryRowChild = (id: string, entry: string): DeskChild => ({
  id,
  kind: "shownRow",
  holds: false,
  row: (library, naming) => {
    const ref = placeOf(library.folders, entry)?.ref
    if (ref === undefined)
      return {
        kind: "shownRow",
        id,
        title: NO_TITLE,
        type: NO_TYPE,
        readable: false,
        locked: false,
        points: "page",
        away: true,
      }
    const real = rowOf(library, ref, naming)
    return {
      ...real,
      kind: "shownRow",
      id,
      points: ref.kind,
      ...(isAway(library, entry) ? { away: true as const } : {}),
    }
  },
})

// エントリ entry が、ゴミ箱の中に在るか、隠して無い物にした物か（映す行で薄く描く物。読めない物のフォルダの中の物は書庫の表に無く、読めない行になる）
const isAway = (library: Library, entry: string): boolean => isAbsent(library, entry)

const deskChild = (desk: Workdesk): DeskChild => ({
  id: deskRowId(desk.room),
  kind: "folder",
  holds: true,
  row: () => ({
    kind: "folder",
    id: deskRowId(desk.room),
    title: desk.title,
    type: NO_TYPE,
    readable: true,
    locked: false,
    desk: { bird: desk.bird, palette: desk.palette },
  }),
})

const bookChild = (desk: Workdesk): DeskChild => ({
  id: deskBookRowId(desk.room),
  kind: "book",
  holds: desk.book !== undefined,
  row: (library, naming) => ({
    kind: "book",
    id: deskBookRowId(desk.room),
    title: (desk.book && titleOf(library, "book", desk.book, naming)) || desk.bookTitle,
    type: NO_TYPE,
    readable: true,
    locked: false,
    ...(desk.book === undefined ? { nothingIn: true as const } : {}),
  }),
})

// ワーカーブックの下に映す、在るブック book の行（作業中のワークルーム自身のブック own か、管理者の作業机の管理者のブック admin）
const shownBookChild = (desk: Workdesk, book: string, which: "own" | "admin"): DeskChild => ({
  id: deskBookRowId(desk.room, which),
  kind: "book",
  holds: true,
  row: (library, naming) => ({
    kind: "book",
    id: deskBookRowId(desk.room, which),
    title: titleOf(library, "book", book, naming) || desk.title,
    type: NO_TYPE,
    readable: true,
    locked: false,
  }),
})

// 作業机とその下の行 place が、中へ入れる行か
export const deskHolds = (folders: Folders, place: DeskPlace): boolean =>
  place.at === "desk" ? true : place.at === "book" ? place.real !== undefined : folders[place.real] !== undefined

// ゴミ箱の行 1 つ: 行と、入れた時刻 trashed と、戻すと入るフォルダの id into（元いたフォルダ。戻れなければ、その上の今も在るフォルダ）と、その名前 place（名前の無い物は NO_TITLE）
export interface TrashRow extends LibraryRow {
  trashed: string
  into: string
  place: string
}

// 時刻 at（ISO）を、その環境の時刻の「2026-11-17 18:05」の形にする
export function shownDateTime(at: string): string {
  const d = new Date(at)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

const NO_TRASH: readonly TrashRow[] = []

// ゴミ箱の直下の行（入れた時刻の新しい順。同じ時刻なら、後から入れた物が先）
export function trashRowsOf(library: Library, naming: Naming): readonly TrashRow[] {
  const refs = trashRefsOf(library.folders)
  if (refs.length === 0) return NO_TRASH
  return trashNewestFirst(refs).map(r => {
    const into = restoreTargetOf(library.folders, r.from)
    const place = titleOf(library, "folder", into, naming) ?? NO_TITLE
    return { ...rowOf(library, r, naming), trashed: r.trashed, into, place }
  })
}

// 時刻 at の新しい順に並べ替えた items（同じ時刻なら、並びの後ろの物が先）
function newestFirst<T>(items: readonly T[], at: (item: T) => string): T[] {
  return [...items].reverse().sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? 1 : -1))
}

// ゴミ箱の並び refs の、見せる順（入れた時刻の新しい順）
const trashNewestFirst = (refs: readonly TrashRef[]): readonly TrashRef[] => newestFirst(refs, r => r.trashed)

// 読めない物のフォルダの直下の物 items の、見せる順（形に合う物を移った時刻の新しい順、そのあと形に合わない物を並びの順）
function unreadableOrder(items: readonly UnreadableItem[]): readonly UnreadableItem[] {
  const fits = items.filter((i): i is UnreadableItem & { ref: UnreadableRef } => i.ref !== BROKEN)
  return [...newestFirst(fits, i => i.ref.moved), ...items.filter(i => i.ref === BROKEN)]
}

// 書庫の画面の中身の一覧が見せている行の id（見せる順）: 開いているフォルダ opened がゴミ箱・読めない物のフォルダ（直下の物 unreadable）なら、その一覧の順、ほかは並びの順。
// ビューと、中身の一覧で行を選ぶコマンドが、同じ順を使う
export function contentIdsOf(
  folders: Folders,
  unreadable: readonly UnreadableItem[],
  opened: string,
  shown: LibraryShown,
): readonly string[] {
  if (opened === TRASH_ID) return trashNewestFirst(trashRefsOf(folders)).map(r => r.id)
  if (opened === UNREADABLE_ID) return unreadableOrder(unreadable).map(i => i.id)
  const under = childrenOf(folders, opened, shown)
  if (under !== undefined) return under.map(c => c.id)
  // ブックは、参照エントリの行も並べる（rowsIn と同じ並び）
  const holder = folders[opened]
  return holder?.folderRole === "book"
    ? bookLineupOf(folders, opened).map(r => r.id)
    : entriesIn(folders, opened).map(r => r.id)
}

// 読めない物の行 1 つ: 読めない物のフォルダの直下の物の id と名前 title。並びの要素が形に合えば（fits）、種類 kind・在った所 place・訳の番号 code・
// 無いタイプ type（W027 のとき。無ければ NO_TYPE）・移った時刻 moved も持つ。形に合わなければ（BROKEN）名前だけ
export type UnreadableRow =
  | {
      shape: "fits"
      id: string
      title: string
      kind: EntryKind
      place: UnreadablePlace
      code: MovedCode
      type: string
      moved: string
    }
  | { shape: typeof BROKEN; id: string; title: string }
// 読めない物が在った所: そのフォルダかブックの id・名前 title（名前の無い物は NO_TITLE）・ブックか trash（ゴミ箱に居た物なら true。id は、ゴミ箱に入れる前に居た所）
interface UnreadablePlace {
  id: string
  title: string
  book: boolean
  trash: boolean
}

const NO_UNREADABLE: readonly UnreadableRow[] = []

// 読めない物が在った所の id: from は、その物を並びに持つフォルダから上へのフォルダの id の列（空なら書庫ホーム）。
// 直近がブックの中のバインダなら、そのブック。roleOf は、フォルダの id の役（folderRole）を引く
export function placeIdOf(from: readonly string[], roleOf: (id: string) => unknown): string {
  const [near = HOME_ID, next] = from
  return roleOf(near) === "binder" && next !== undefined && roleOf(next) === "book" ? next : near
}

// 追加プラグインを無効にしたら移る物 moved が在る所ごとの数（在る所の名前 title。名前の無い物は NO_TITLE。在る所が最初に出た順）。
// book は在る所がブックか、pages は数えた物がどれもページか
export interface MovedPlace {
  id: string
  title: string
  book: boolean
  count: number
  pages: boolean
}
export function movedPlacesOf(moved: readonly MovedIfOff[], library: Library, naming: Naming): readonly MovedPlace[] {
  const roleOf = (id: string): unknown => library.folders[id]?.folderRole
  const placeOfHolder = new Map<string, string>()
  const places = new Map<string, MovedPlace>()
  for (const m of moved) {
    const id =
      placeOfHolder.get(m.holder) ??
      placeIdOf([m.holder, ...foldersOver(library.folders, m.holder).map(f => f.id)], roleOf)
    placeOfHolder.set(m.holder, id)
    const was = places.get(id)
    const title = was?.title ?? titleOf(library, "folder", id, naming) ?? NO_TITLE
    const book = roleOf(id) === "book"
    places.set(id, { id, title, book, count: (was?.count ?? 0) + 1, pages: (was?.pages ?? true) && m.kind === "page" })
  }
  return [...places.values()]
}

// 読めない物のフォルダの直下の物 items の行（移った時刻の新しい順。同じ時刻なら、後から移った物が先。形に合わない物は最後に並びの順）。
// 在った所は、書庫の表 library に在ればそこから、無ければ（そのブックもあとから移った）読めない物のフォルダの直下の物の行から名前を引く。
// バインダの中に居たページは、そのバインダを持つブックを在った所とする（ブックの外のバインダなら、そのバインダ）
export function unreadableRowsOf(
  items: readonly UnreadableItem[],
  library: Library,
  naming: Naming,
): readonly UnreadableRow[] {
  if (items.length === 0) return NO_UNREADABLE
  const moved = new Map(items.map(i => [i.id, i.row]))
  const roleOf = (id: string): unknown =>
    library.folders[id]?.folderRole ?? (moved.get(id) as { folderRole?: unknown } | undefined)?.folderRole
  const placeOf = (from: readonly string[], trash: boolean): UnreadablePlace => {
    const id = placeIdOf(from, roleOf)
    const title = titleOf(library, "folder", id, naming) ?? rowTitle(moved.get(id), "book", naming) ?? NO_TITLE
    return { id, title, book: roleOf(id) === "book", trash }
  }
  return unreadableOrder(items).map((item): UnreadableRow => {
    if (item.ref === BROKEN)
      return { shape: BROKEN, id: item.id, title: rowTitle(item.row, "page", naming) ?? NO_TITLE }
    const { entry, from, code, type, moved: at } = item.ref
    const trashed = "trashed" in entry
    return {
      shape: "fits",
      id: item.id,
      title: rowTitle(item.row, entry.kind, naming) ?? NO_TITLE,
      kind: entry.kind,
      place: placeOf(trashed ? entry.from : from, trashed),
      code,
      type: type ?? NO_TYPE,
      moved: at,
    }
  })
}

// 行の中へ入れるか（中身の一覧にその中身を出せるか）: フォルダ・ブック・バインダで、表に在る物
export const holdsRows = (row: LibraryRow): boolean =>
  row.kind !== "page" && row.kind !== "shownRow" && row.readable && row.nothingIn !== true
