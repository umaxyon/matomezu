// 書庫の画面がフォルダの下に映す物: ワークルームのフォルダの下の作業机（workdesk-rows.ts。行の id は作業机ごとに作る）と、
// システムフォルダの下に映すバックヤードの中のブック（shown-under.ts。行は実の id のまま）と、システムフォルダの下に映す行（shown-row-defs.ts。行の id は持ち主が決める）。
// 管理者のブックは、管理者の作業机の下に映す。映す作業机が無い（管理者を置いていない・管理者の部屋が空室）なら、ワークルームのフォルダの直下に実の id のまま映す。
// 映したブックとその中の物は、画面の上ではそのシステムフォルダの下に在るとして、パンくず・ツリー・開いている所を出す（shownOver）
import type { CoreCatalog } from "../../../core/core-catalog"
import { type Folder, type Folders, TRASH_ID } from "../../../core/folders"
import { foldersOver, systemFolderOf } from "../../../core/folders-tree"
import { ADMIN_BOOK } from "../participant/admin-book"
import { type Workdesk, workdesksReadsOf } from "../participant/workdesks"
import { NO_SHOWN_ROWS, type ShownRows, shownRowsDefsOf, shownRowsReadsOf } from "./shown-row-defs"
import { NO_SHOWN_BACKYARDS, type ShownBackyards, shownBackyardsOf } from "./shown-under"
import { systemFolderIdOf, WORKROOMS } from "./system-folders"
import { NO_DESKS } from "./workdesk-rows"

// 書庫の画面がフォルダの下に映す物: 作業机 desks と、システムフォルダの印から映すバックヤードの印へ backyards と、
// システムフォルダの印から映す行へ rows（shown-row-defs.ts）
export interface LibraryShown {
  desks: readonly Workdesk[]
  backyards: ShownBackyards
  rows: ShownRows
  hiddenFromVisitors: ReadonlySet<string> // 書庫の画面に出さない、システムフォルダの印とゴミ箱の id（ビジターの窓だけ。hiddenFromVisitorsOf）
}
const NO_HIDDEN: ReadonlySet<string> = new Set()
export const NOTHING_SHOWN: LibraryShown = {
  desks: NO_DESKS,
  backyards: NO_SHOWN_BACKYARDS,
  rows: NO_SHOWN_ROWS,
  hiddenFromVisitors: NO_HIDDEN,
}

// 読むのはシステムフォルダと対象の定義なので、その 2 つで覚える
const hiddenKept = new WeakMap<object, WeakMap<object, ReadonlySet<string>>>()

// ビジターの窓で書庫の画面に出さない物: ゴミ箱の id と、映す行の読む種類（reads）に、ビジターに見せない種類が在るシステムフォルダの印（届かない物を、無い物として見せないため）
function hiddenFromVisitorsOf(catalog: Pick<CoreCatalog, "systemFolders" | "subjects">): ReadonlySet<string> {
  const bySubjects = hiddenKept.get(catalog.systemFolders) ?? new WeakMap<object, ReadonlySet<string>>()
  hiddenKept.set(catalog.systemFolders, bySubjects)
  const kept = bySubjects.get(catalog.subjects)
  if (kept) return kept
  const made = new Set([
    TRASH_ID,
    ...[...shownRowsDefsOf(catalog)]
      .filter(([, def]) => def.reads !== undefined && catalog.subjects.get(def.reads)?.shownToVisitors !== true)
      .map(([mark]) => mark),
  ])
  bySubjects.set(catalog.subjects, made)
  return made
}

// 書庫の画面がフォルダの下に映す物を出すのに読むレコードの種類（作業机と、映す行が読むレコード）。書庫の画面とそのコマンドの readsSubjects に書く
export const libraryShownReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...workdesksReadsOf(catalog), ...shownRowsReadsOf(catalog)]),
]

type ByHidden = WeakMap<ReadonlySet<string>, LibraryShown>
const shownKept = new WeakMap<readonly Workdesk[], WeakMap<ShownBackyards, WeakMap<ShownRows, ByHidden>>>()

const withAdminKept = new WeakMap<ShownBackyards, ShownBackyards>()

// 映すバックヤード backyards に、ワークルームのフォルダの直下に管理者のブックのバックヤードを映す事を足した物（同じ backyards なら同じ値）
function withAdminBookUnderWorkrooms(backyards: ShownBackyards): ShownBackyards {
  const kept = withAdminKept.get(backyards)
  if (kept) return kept
  const made: ShownBackyards = new Map([...backyards, [WORKROOMS.id, ADMIN_BOOK.id]])
  withAdminKept.set(backyards, made)
  return made
}

// 作業机 desks と映すバックヤード backyards と映す行 records と出さないシステムフォルダ hidden（同じ desks と backyards と records と hidden なら同じ値）
function shownOf(
  desks: readonly Workdesk[],
  backyards: ShownBackyards,
  records: ShownRows,
  hidden: ReadonlySet<string>,
): LibraryShown {
  const byDesks = shownKept.get(desks) ?? new WeakMap<ShownBackyards, WeakMap<ShownRows, ByHidden>>()
  shownKept.set(desks, byDesks)
  const byBackyards = byDesks.get(backyards) ?? new WeakMap<ShownRows, ByHidden>()
  byDesks.set(backyards, byBackyards)
  const byRecords = byBackyards.get(records) ?? new WeakMap<ReadonlySet<string>, LibraryShown>()
  byBackyards.set(records, byRecords)
  const kept = byRecords.get(hidden)
  if (kept) return kept
  const made = { desks, backyards, rows: records, hiddenFromVisitors: hidden }
  byRecords.set(hidden, made)
  return made
}

type ShownCatalog = Pick<CoreCatalog, "backyards" | "systemFolders" | "subjects">
const hiddenIn = (catalog: ShownCatalog, visitor: boolean) => (visitor ? hiddenFromVisitorsOf(catalog) : NO_HIDDEN)

// 機能台帳 catalog の映すバックヤードと、作業机 desks と、映す行 records（同じ desks と records と台帳なら同じ値）。
// 作業机が管理者のブックを映さなければ、ワークルームのフォルダの直下に映す。ビジターの窓（visitor）なら、hiddenFromVisitorsOf を出さない
export function libraryShownFrom(
  catalog: ShownCatalog,
  desks: readonly Workdesk[],
  records: ShownRows,
  visitor = false,
): LibraryShown {
  const own = shownBackyardsOf(catalog)
  const underWorkrooms = catalog.backyards.has(ADMIN_BOOK.id) && !desks.some(d => d.admin !== undefined)
  return shownOf(desks, underWorkrooms ? withAdminBookUnderWorkrooms(own) : own, records, hiddenIn(catalog, visitor))
}

// 作業机を映さず、バックヤードと映す行 records だけを映す物（書庫の検索など、作業机の下を出さない所。管理者のブックも出さない）
export const libraryShownWithoutDesks = (catalog: ShownCatalog, records: ShownRows, visitor = false): LibraryShown =>
  shownOf(NO_DESKS, shownBackyardsOf(catalog), records, hiddenIn(catalog, visitor))

// システムフォルダの行 row の下に映すバックヤードの印（映さなければ undefined）
export const shownBackyardUnder = (shown: LibraryShown, row: Folder | undefined): string | undefined => {
  const mark = systemFolderOf(row)
  return mark === undefined ? undefined : shown.backyards.get(mark)
}

// バックヤードの印 backyard を映しているシステムフォルダの行（映していない・行が無ければ undefined）
function folderShowing(folders: Folders, shown: Pick<LibraryShown, "backyards">, backyard: string): Folder | undefined {
  for (const [mark, yard] of shown.backyards)
    if (yard === backyard) {
      const id = systemFolderIdOf(folders, mark)
      return id === undefined ? undefined : folders[id]
    }
  return undefined
}

// 画面の上で、エントリ entry を入れているフォルダ（近い順）: foldersOver のうち、映しているバックヤードを、それを映すシステムフォルダとその上に置き換えた物。
// 映していないバックヤードの中の物は foldersOver のまま
export function shownOver(folders: Folders, entry: string, shown: LibraryShown): Folder[] {
  const over = foldersOver(folders, entry)
  if (shown.backyards.size === 0) return over
  const at = over.findIndex(f => f.folderRole === "backyard")
  const yard = over[at]
  if (yard?.folderRole !== "backyard") return over
  const folder = folderShowing(folders, shown, yard.backyard)
  return folder === undefined ? over : [...over.slice(0, at), folder, ...foldersOver(folders, folder.id)]
}

// エントリ entry が、画面の上で映しているバックヤードの中の物か（映していないバックヤードの中の物は false）
export const inShownBackyard = (folders: Folders, entry: string, shown: Pick<LibraryShown, "backyards">): boolean => {
  if (shown.backyards.size === 0) return false
  const yard = foldersOver(folders, entry).find(f => f.folderRole === "backyard")
  return yard?.folderRole === "backyard" && folderShowing(folders, shown, yard.backyard) !== undefined
}

// エントリ entry が、定義の shownUnder で書庫のシステムフォルダの下に映すバックヤードの中の物か（どの窓でも同じ答え。ワークルームのフォルダに映すことのある管理者のブックは数えない）
export const inShownUnderBackyard = (
  catalog: Pick<CoreCatalog, "backyards">,
  folders: Folders,
  entry: string,
): boolean => inShownBackyard(folders, entry, { backyards: shownBackyardsOf(catalog) })
