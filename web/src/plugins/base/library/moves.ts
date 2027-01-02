// 書庫のエントリを動かす・ゴミ箱に入れる・ゴミ箱から戻す計算と、ゴミ箱とバックヤードの並びの読み方（書庫が対象のアクションと、落とせるかの読みが使う）。
// 動かす計算が見るのは木の形（どのフォルダが何を持てるか・自分の中へは動かせない）と、まとまるタイプのページがバインダを離れるときのバインダの出来方・消え方だけ。
// 持てる種類か・中に在るか・名前の空け方は core の決まりを呼ぶ。名前の重なりを断る事・タイプごとのほかの決まり・ロックは、ここでは見ない

import type { CoreCatalog } from "../../../core/core-catalog"
import { canHold, inBackyard, isWithin, type MoveRefusal, placeOf, removedEntry } from "../../../core/entries"
import { freeTitle, type Naming, titleOf, titlesIn } from "../../../core/entry-titles"
import {
  type AnyEntryRef,
  type BinderFolder,
  backyardIdOf,
  type Folder,
  type Folders,
  HOME_ID,
  type Library,
  libraryReferencesOf,
  type PageRow,
  TRASH_ID,
  type TrashFolder,
  type TrashRef,
  type WorkKey,
} from "../../../core/folders"
import {
  foldersOver,
  inTrash,
  type SystemFolderOrders,
  systemFolderIndex,
  systemFolderOf,
} from "../../../core/folders-tree"
import type { LineupEntry } from "../../../core/schema/book"
import { isMoveRefusal, placedEntry, withFolders } from "../utils/placed-entry"

// エントリ entry を、フォルダ into の index 番目（動かす物を除いて数える。言わなければ末尾）へ動かした書庫。
// 同じフォルダの中の並べ替えも。動かせなければ、その訳。how が "copy"（写したばかりの物を写す先へ置く）なら、バックヤードの中のブックからも出し、
// バックヤードの中のブック・バインダへも入れる（バックヤードそのものへは入れない）
export function movedEntry(
  library: Library,
  entry: string,
  into: string,
  index?: number,
  how: Placing = "move",
): Library | MoveRefusal {
  const { folders } = library
  const place = placeOf(folders, entry)
  if (!place) return "no-entry"
  const to = folders[into]
  if (!to) return "no-folder"
  if (to.folderRole === "trash" || inTrash(folders, entry) || inTrash(folders, into)) return "in-trash"
  if (crossesBackyard(folders, entry, into, how)) return "in-backyard"
  if (isWithin(folders, into, entry)) return "into-itself"
  if (!canHold(to, place.ref.kind)) return "kind"
  const { holder } = place
  const ref = { kind: place.ref.kind, id: entry } as AnyEntryRef
  const others = to.lineup.filter(r => r.id !== entry)
  const at = index ?? others.length
  if (at > others.length) return "past-end"
  if (holder.id === to.id && holder.lineup.findIndex(r => r.id === entry) === at) return "same-place"
  const placed = { ...to, lineup: [...others.slice(0, at), ref, ...others.slice(at)] } as Folder
  if (holder.id === to.id) return withFolders(library, { [to.id]: placed })
  return withFolders(library, {
    [holder.id]: { ...holder, lineup: holder.lineup.filter(r => r.id !== entry) } as Folder,
    [to.id]: placed,
  })
}

// 置き方: 動かす（move）か、写したばかりの物を写す先へ置く（copy）か
export type Placing = "move" | "copy"

// エントリ entry を into へ置くと、バックヤードに出し入れする事になるか（how は movedEntry と同じ）
const crossesBackyard = (folders: Folders, entry: string, into: string, how: Placing): boolean =>
  how === "copy" ? folders[into]?.folderRole === "backyard" : inBackyard(folders, entry) || inBackyard(folders, into)

// 書庫にまだ無いページかバインダ made（バインダは中のページごと）の行を足して、フォルダ into の index 番目（言わなければ末尾）に置いた書庫。
// 同じ id の行がもう在れば no-entry。置けない訳は placedEntry と同じ
export function placedMade(library: Library, made: LineupEntry, into: string, index?: number): Library | MoveRefusal {
  const rows = made.kind === "binder" ? made.lineup : [made]
  if (made.id in library.folders || rows.some(p => p.id in library.pages || p.id in library.folders)) return "no-entry"
  const pages = { ...library.pages, ...Object.fromEntries(rows.map(p => [p.id, p as PageRow])) }
  if (made.kind !== "binder")
    return placedEntry({ pages, folders: library.folders }, { kind: "page", id: made.id }, into, index)
  const row: BinderFolder = {
    folderRole: "binder",
    id: made.id,
    title: made.title,
    pageType: made.pageType,
    lineup: made.lineup.map(p => ({ kind: "page", id: p.id })),
  }
  return placedEntry(
    { pages, folders: { ...library.folders, [row.id]: row } },
    { kind: "binder", id: row.id },
    into,
    index,
  )
}

// 書庫 library のバックヤード（印 backyard）の中のブック（id と workKey。並びの順。バックヤードが無ければ空）
export function backyardBooksOf(
  library: Pick<Library, "folders">,
  backyard: string,
): readonly { id: string; workKey: WorkKey }[] {
  const row = library.folders[backyardIdOf(backyard)]
  return row?.folderRole === "backyard" ? row.lineup.map(r => ({ id: r.id, workKey: r.workKey })) : []
}

// エントリ entry を、入れているフォルダから外して、ゴミ箱の末尾へ入れた書庫（入れた時刻 at と、元いたフォルダから上への id の列を、ゴミ箱の並びのエントリが持つ。
// 入れた物の行は変えない。ゴミ箱の行が無ければ作る）。エントリが無い（no-entry）か、もうゴミ箱かその中に在る（in-trash）か、バックヤードかその中に在れば（in-backyard）、その訳
export function trashedEntry(library: Library, entry: string, at: string): Library | MoveRefusal {
  const { folders } = library
  const place = placeOf(folders, entry)
  if (!place) return "no-entry"
  if (place.holder.folderRole === "trash" || inTrash(folders, entry)) return "in-trash"
  if (inBackyard(folders, entry)) return "in-backyard"
  const { holder } = place
  const kept = folders[TRASH_ID]
  const trash: TrashFolder = kept?.folderRole === "trash" ? kept : { folderRole: "trash", id: TRASH_ID, lineup: [] }
  const ref = {
    kind: place.ref.kind,
    id: entry,
    trashed: at,
    from: foldersOver(folders, entry).map(f => f.id),
  } as TrashRef
  return withFolders(library, {
    [holder.id]: { ...holder, lineup: holder.lineup.filter(r => r.id !== entry) } as Folder,
    [TRASH_ID]: { ...trash, lineup: [...trash.lineup, ref] },
  })
}

// ゴミ箱の直下のエントリ entry を、フォルダ into の末尾へ戻した書庫。ゴミ箱の直下に無い（no-entry）・先のフォルダが無い（no-folder）・
// 先がゴミ箱かその中（in-trash）・先のフォルダが持てない種類（kind）なら、その訳
export function restoredEntry(
  library: Library,
  entry: string,
  into: string,
  defs: SystemFolderOrders,
): Library | MoveRefusal {
  const { folders } = library
  const trash = folders[TRASH_ID]
  const ref = trashRefOf(folders, entry)
  if (!trash || !ref) return "no-entry"
  const to = folders[into]
  if (!to) return "no-folder"
  if (to.folderRole === "trash" || inTrash(folders, into)) return "in-trash"
  if (!canHold(to, ref.kind)) return "kind"
  const back = { kind: ref.kind, id: entry } as AnyEntryRef
  // システムフォルダは、書庫ホームの先頭の、決めた順（defs は機能台帳の systemFolders）の所へ戻る（ほかの物は末尾）
  const mark = systemFolderOf(folders[entry])
  const at = mark === undefined || to.id !== HOME_ID ? to.lineup.length : systemFolderIndex(folders, mark, defs)
  return withFolders(library, {
    [TRASH_ID]: { ...trash, lineup: trash.lineup.filter(r => r.id !== entry) } as Folder,
    [to.id]: { ...to, lineup: [...to.lineup.slice(0, at), back, ...to.lineup.slice(at)] } as Folder,
  })
}

// フォルダ folder が、ブックの外のバインダ（書庫ホームかフォルダの直下のバインダ）か
function binderOutsideBooks(folders: Folders, folder: string): boolean {
  const over = placeOf(folders, folder)?.holder.folderRole
  return folders[folder]?.folderRole === "binder" && (over === "home" || over === "folder")
}

// 作るバインダの印: エントリを動かすときに、そのページだけのバインダを作って入れる
export const NEW_BINDER = "new-binder"

// エントリ entry をフォルダ into へ動かすときに、into へ入る物: まとまるタイプ（grouping が binder）のページを、バインダからバインダでない所へ動かすなら、
// そのページだけの新しいバインダ（NEW_BINDER）。ただし、ブックの外の、中がそのページだけのバインダからなら、そのバインダ。ほかは entry そのもの。
// entry がどこにも入っていなければ undefined
export function carriedEntry(
  catalog: CoreCatalog,
  { pages, folders }: Library,
  entry: string,
  into: string,
): AnyEntryRef | typeof NEW_BINDER | undefined {
  const place = placeOf(folders, entry)
  if (!place) return undefined
  const { holder, ref } = place
  const to = folders[into]
  const page = pages[entry]
  const leaves = ref.kind === "page" && holder.folderRole === "binder" && to !== undefined && to.folderRole !== "binder"
  if (!leaves || !page || catalog.pageTypes.get(page.type)?.grouping !== "binder") return ref
  return binderOutsideBooks(folders, holder.id) && holder.lineup.length === 1
    ? { kind: "binder", id: holder.id }
    : NEW_BINDER
}

// 書庫 library で、フォルダ from がブックの外のバインダで空なら、それを行ごと消した書庫（ほかは library のまま）
function withoutEmptied(library: Library, from: Folder): Library {
  const now = library.folders[from.id]
  if (now?.folderRole !== "binder" || now.lineup.length > 0 || !binderOutsideBooks(library.folders, from.id))
    return library
  const gone = removedEntry(library, from.id)
  return isMoveRefusal(gone) ? library : gone
}

// エントリを動かした結果: 動かした書庫 next と、into へ入った物 carried（carriedEntry の物。作ったバインダなら、その id）と、作ったバインダの id と名前 made
export interface EntryMoved {
  next: Library
  carried: AnyEntryRef
  made?: { id: string; title: string }
}

// エントリ entry を、フォルダ into の index 番目（動かす物を除いて数える。言わなければ末尾）へ動かした書庫（movedEntry に、バインダの出来方・消え方を足した物。純粋）。
// into へ入る物は carriedEntry が決める。新しいバインダを作るなら、その id を newId で振り（newId は書庫のページ・フォルダの行の id と重ならない値を振る物を渡す。
// run の文脈の newId は core が重なる値を飛ばし、落とせるかを読むとき〈drop.ts〉は、run の外で、書庫に残さない id を自分で飛ばして振る）、
// 名前は「元のバインダの名前 - ページの名前」（片方が無題なら、もう片方の名前だけ）で、into の直下の名前と重なれば番号を付け（freeTitle）、
// into の index 番目に置いてページを入れる。
// ページが出て空になったブックの外のバインダは、行ごと消す（ブックの中のバインダは、空になっても残る）。動かせなければ、その訳。how は movedEntry と同じ
export function movedWithBinders(
  catalog: CoreCatalog,
  library: Library,
  entry: string,
  into: string,
  index: number | undefined,
  naming: Naming,
  newId: () => string,
  how: Placing = "move",
): EntryMoved | MoveRefusal {
  const carried = carriedEntry(catalog, library, entry, into)
  const from = placeOf(library.folders, entry)?.holder
  if (!carried || !from) return "no-entry"
  if (carried !== NEW_BINDER) {
    const moved = movedEntry(library, carried.id, into, index, how)
    return isMoveRefusal(moved) ? moved : { next: withoutEmptied(moved, from), carried }
  }
  const to = library.folders[into]
  if (!to) return "no-folder"
  if (from.folderRole !== "binder") return "kind"
  if (to.folderRole === "trash" || inTrash(library.folders, entry) || inTrash(library.folders, into)) return "in-trash"
  if (crossesBackyard(library.folders, entry, into, how)) return "in-backyard"
  const id = newId()
  const named = [titleOf(library, "binder", from.id, naming), titleOf(library, "page", entry, naming)]
  const title = freeTitle(named.filter(t => t !== undefined).join(" - "), titlesIn(library, to, naming))
  const binder: BinderFolder = {
    folderRole: "binder",
    id,
    title,
    pageType: from.pageType,
    lineup: [{ kind: "page", id: entry }],
  }
  const left: BinderFolder = { ...from, lineup: from.lineup.filter(r => r.id !== entry) }
  const placed = placedEntry(
    withFolders(library, { [from.id]: left, [id]: binder }),
    { kind: "binder", id },
    into,
    index,
  )
  if (isMoveRefusal(placed)) return placed
  return { next: withoutEmptied(placed, from), carried: { kind: "binder", id }, made: { id, title } }
}

// ゴミ箱の並びのエントリ（入れた時刻と、元いたフォルダの列を持つ。入れた順）
export function trashRefsOf(folders: Folders): readonly TrashRef[] {
  const trash = folders[TRASH_ID]
  return trash?.folderRole === "trash" ? trash.lineup : []
}

// ゴミ箱の直下のエントリ entry の、ゴミ箱の並びのエントリ（無ければ undefined）
export const trashRefOf = (folders: Folders, entry: string): TrashRef | undefined =>
  trashRefsOf(folders).find(r => r.id === entry)

// フォルダ folder の直下で、名前が title のエントリ（except のエントリは除く。無ければ undefined）
export const titledIn = (
  library: Library,
  folder: Folder,
  title: string,
  naming: Naming,
  except?: string,
): AnyEntryRef | undefined =>
  libraryReferencesOf(folder).find(r => r.id !== except && titleOf(library, r.kind, r.id, naming) === title)
