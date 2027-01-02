// 書庫が対象のアクションが使う、エントリの読み方と変え方: ゴミ箱の外に在るエントリ・動かせる先・名前を変える・重ならない名前にする・ゴミ箱から戻す先

import { binderHolds } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { type EntryKind, isWithin, type MoveRefusal, placeOf, removedEntry } from "../../../core/entries"
import { freeTitle, type Naming, retitled, titleOf, titlesIn } from "../../../core/entry-titles"
import {
  type AnyEntryRef,
  type Folder,
  type Folders,
  HOME_ID,
  type HomeOrFolder,
  type Library,
  type PageMeta,
  type PlainFolder,
} from "../../../core/folders"
import { bookOf } from "../../../core/folders-books"
import { atOutsideBinderPlace, bookIdOf, foldersOver, inTrash, isKeptSystemFolder } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import type { NO_PERMISSION } from "../../../core/inspect"
import type { Book } from "../../../core/schema/book"
import { leavesOutsideBinder } from "../pages/page-remove"
import { isMoveRefusal, placedEntry } from "../utils/placed-entry"
import { restoredEntry, titledIn, trashRefOf } from "./moves"

// フォルダ into の直下に在る（か、そこへ入れる）エントリ entry（種類 kind）の、そのフォルダのほかの物と重ならない名前（重なっていれば「名前 2」から番号を付ける。重ならなければ今の名前）。
// 名前を持たない物・フォルダが無いときは undefined
export function freeTitleIn(
  library: Library,
  kind: EntryKind,
  entry: string,
  into: string,
  naming: Naming,
): string | undefined {
  const holder = library.folders[into]
  const title = titleOf(library, kind, entry, naming)
  return !holder || title === undefined ? undefined : freeTitle(title, titlesIn(library, holder, naming, entry))
}

// ゴミ箱の外のどこか（書庫ホーム・フォルダ・ブック・バインダ）に入っているエントリ entry の、入れているフォルダと並びのエントリ。
// ゴミ箱かその中の物、どこにも入っていない物（書庫ホーム・ゴミ箱）は undefined
export function placedOutsideTrash(folders: Folders, entry: string): { holder: Folder; ref: AnyEntryRef } | undefined {
  const place = placeOf(folders, entry)
  if (!place || place.holder.folderRole === "trash" || inTrash(folders, entry)) return undefined
  return place
}

// 写せる（コピー・郵便で送る）物か: ゴミ箱の外に在るページ・バインダ・ブック（フォルダは写さない）で、ページ・バインダなら、そのタイプが複製を名乗る（duplicates）物。
// ブックは中のページを見ない（写せないページを持てば、行うときに断る）。typeOf はページのタイプ（読めなければ undefined）
export function copyable(
  folders: Folders,
  entry: string,
  typeOf: (page: string) => string | undefined,
  duplicates: (type: string) => boolean,
): boolean {
  const kind = placedOutsideTrash(folders, entry)?.ref.kind
  if (kind === "book") return true
  if (kind !== "page" && kind !== "binder") return false
  const row = folders[entry]
  const type = row?.folderRole === "binder" ? row.pageType : typeOf(entry)
  return type === undefined || duplicates(type)
}

// エントリ entry がゴミ箱の外のどこにも入っていない（placedOutsideTrash に無い）断り
export const notPlacedDeclined = (entry: string): Declined => ({
  declined: `entry: ${idInText(entry)} is not in the library home, a folder, a book or a binder outside the trash`,
})

// バックヤードの直下に在るエントリ entry の断り
export const inBackyardDeclined = (entry: string): Declined => ({
  declined: `entry: ${idInText(entry)} is in a backyard`,
})

// ゴミ箱の外のブックかバインダ holder に入っていて、読めないエントリ entry の断り: ブックの中なら、そのブックを読めない。ブックの外なら、バインダ holder に読めないページが在る
export function unreadHolderDeclined(folders: Folders, entry: string, holder: string): Declined {
  const book = bookIdOf(folders, entry)
  return book !== undefined
    ? { declined: `entry: book ${idInText(book)} holding ${idInText(entry)} cannot be read` }
    : { declined: `entry: binder ${idInText(holder)} holding ${idInText(entry)} has a page that cannot be read` }
}

// ブックかバインダの中に在る（ゴミ箱の中でない）エントリ entry（ブックの中のページ・バインダ）か
export const placedInBook = (folders: Folders, entry: string): boolean => {
  const role = placedOutsideTrash(folders, entry)?.holder.folderRole
  return role === "book" || role === "binder"
}

// ブックの中に在る（ゴミ箱の外の）エントリ entry を入れているブック（ブックの中に無ければ undefined）
export function bookHolding(library: Library, entry: string): Book | undefined {
  if (!placedInBook(library.folders, entry)) return undefined
  const id = bookIdOf(library.folders, entry)
  return id === undefined ? undefined : bookOf(library, id)
}

// 書庫から消す（entry-remove）物: ブックの中のページ・バインダか、ブックの外のバインダの最後の 1 枚でないページ（ブックの外のバインダは空にならない。直下の物はゴミ箱に入れる）
export const removesInside = (folders: Folders, entry: string): boolean => removeCheck(folders, entry) === REMOVES

// removesInside の答えの訳: 消す物（REMOVES）か、消さない訳。not-placed はゴミ箱の外のどこにも入っていない、directly-in-folder は書庫ホームかフォルダの直下に在る、
// in-backyard はバックヤードの直下に在る、last-in-binder はブックの外のバインダの最後の 1 枚
export const REMOVES = "removes"
export type NotRemoved = "not-placed" | "directly-in-folder" | "in-backyard" | "last-in-binder"

// removesInside と同じ決まりで、消す物なら REMOVES、消さなければ当たった訳
export function removeCheck(folders: Folders, entry: string): typeof REMOVES | NotRemoved {
  const holder = placedOutsideTrash(folders, entry)?.holder
  if (!holder) return "not-placed"
  if (holder.folderRole === "home" || holder.folderRole === "folder") return "directly-in-folder"
  if (holder.folderRole !== "book" && holder.folderRole !== "binder") return "in-backyard"
  return bookIdOf(folders, entry) !== undefined || (holder.folderRole === "binder" && leavesOutsideBinder(holder))
    ? REMOVES
    : "last-in-binder"
}

// 書庫ホームかフォルダの直下に在る（ゴミ箱の中でない）エントリ entry の、入れているフォルダと並びのエントリ。
// ブック・バインダの中の物、ゴミ箱かその中の物、どこにも入っていない物（書庫ホーム・ゴミ箱）は undefined
export function placedOutsideBooks(
  folders: Folders,
  entry: string,
): { holder: Exclude<HomeOrFolder, { folderRole: "trash" }>; ref: AnyEntryRef } | undefined {
  const place = placedOutsideTrash(folders, entry)
  if (!place) return undefined
  const { holder, ref } = place
  return holder.folderRole === "home" || holder.folderRole === "folder" ? { holder, ref } : undefined
}

// エントリを入れられるフォルダか: 書庫ホームかフォルダで、ゴミ箱の中でない
export const holdsEntries = (folders: Folders, id: string): boolean => {
  const f = folders[id]
  return (f?.folderRole === "home" || f?.folderRole === "folder") && !inTrash(folders, id)
}

// エントリ entry を、フォルダ into へ動かす（同じフォルダの中の並べ替えも）のを、書庫が対象のアクションが扱うか: entry がゴミ箱の外に在り、into がゴミ箱の外のフォルダ・ブック・バインダで、
// まとまるタイプ（grouping が binder）のページなら、バインダから、同じタイプで紙と向きのそろうバインダへと、バインダでない所へ（そのページだけのバインダが出来る。
// moves.ts の movedWithBinders）。まとまらないタイプのページなら、バインダでない所へ（ブックと書庫ホーム・フォルダの間も）。
// バインダなら、ブックと書庫ホーム・フォルダの間も（空のバインダはブックの外へ出さない）。ブック・フォルダなら、ブックの外へだけ。
// 持てる種類か・自分の中へでないかは、moves.ts の movedWithBinders が core の決まり（canHold・isWithin）で見る
export const movesInto = (catalog: CoreCatalog, library: Library, entry: string, into: string): boolean =>
  moveIntoCheck(catalog, library, entry, into) === MOVES

// movesInto の答えの訳: 扱う（MOVES）か、扱わない決まり。not-placed は entry がゴミ箱の外のどこにも入っていない、no-folder は into がフォルダの表に無い、
// into-trash は into がゴミ箱かその中、loose-page-into-binder はまとまらないタイプのページをバインダへ、grouped-page-outside-binder はまとまるタイプのページがバインダに入っていない、
// binder-of-another-type は into が別のタイプのバインダ、paper-differs は into のバインダと紙か向きがそろわない、empty-binder-leaves-book は空のバインダをブックの外へ、
// into-book-or-binder はブック・フォルダをブックかバインダへ
export const MOVES = "moves"
export type NotMovedInto =
  | "not-placed"
  | "no-folder"
  | "into-trash"
  | "loose-page-into-binder"
  | "grouped-page-outside-binder"
  | "binder-of-another-type"
  | "paper-differs"
  | "empty-binder-leaves-book"
  | "into-book-or-binder"

// movesInto と同じ決まりで、扱うなら MOVES、扱わなければ当たった決まり
export function moveIntoCheck(
  catalog: CoreCatalog,
  { pages, folders }: Library,
  entry: string,
  into: string,
): typeof MOVES | NotMovedInto {
  const place = placedOutsideTrash(folders, entry)
  const to = folders[into]
  if (!place) return "not-placed"
  if (!to) return "no-folder"
  if (to.folderRole === "trash" || inTrash(folders, into)) return "into-trash"
  const from = place.holder.folderRole
  if (place.ref.kind === "page") {
    const page = pages[entry]
    if (!page || catalog.pageTypes.get(page.type)?.grouping !== "binder")
      return to.folderRole !== "binder" ? MOVES : "loose-page-into-binder"
    if (from !== "binder") return "grouped-page-outside-binder"
    if (to.folderRole !== "binder") return MOVES
    return binderTakes(catalog, { pages, folders }, into, page)
  }
  if (place.ref.kind === "binder") {
    const leaves = from === "book" && to.folderRole !== "book"
    return !leaves || !binderIsEmpty(folders, entry) ? MOVES : "empty-binder-leaves-book"
  }
  return to.folderRole !== "book" && to.folderRole !== "binder" ? MOVES : "into-book-or-binder"
}

// エントリ entry を into へ動かすのを、書庫が対象のアクションが扱わない訳 why（moveIntoCheck の答え）の断り
export function notMovedIntoDeclined(why: NotMovedInto, entry: string, into: string): Declined {
  const e = idInText(entry)
  const to = idInText(into)
  switch (why) {
    case "not-placed":
      return notPlacedDeclined(entry)
    case "no-folder":
      return { declined: `into: there is no folder ${to}` }
    case "into-trash":
      return { declined: `into: ${to} is the trash or in it` }
    case "loose-page-into-binder":
      return { declined: `into: ${to} is a binder, and ${e} is a page of a type not kept in binders` }
    case "grouped-page-outside-binder":
      return { declined: `entry: ${e} is a page of a type kept in binders, but it is not in a binder` }
    case "binder-of-another-type":
      return { declined: `into: binder ${to} is of another page type than ${e}` }
    case "paper-differs":
      return { declined: `into: the pages of binder ${to} differ from ${e} in paper or orientation` }
    case "empty-binder-leaves-book":
      return { declined: `entry: binder ${e} is empty, and an empty binder stays in its book` }
    case "into-book-or-binder":
      return { declined: `into: ${to} is a book or a binder, and ${e} goes only into the library home or a folder` }
  }
}

// 新しいブック・フォルダを作る先: フォルダ opened がエントリを入れられれば、そこ。入れられなければ（ブック・バインダ）、それを入れている一番近い書庫ホームかフォルダ。
// ゴミ箱とその中なら undefined
export const holderForNew = (folders: Folders, opened: string): string | undefined =>
  holdsEntries(folders, opened) ? opened : foldersOver(folders, opened).find(f => holdsEntries(folders, f.id))?.id

// 新しいページを作る先: フォルダ opened が、書庫ホーム・フォルダ・ブック・ブックの外のバインダ（どれもゴミ箱の外）なら、そこ。
// ほか（ブックの中のバインダ）は、それを入れている一番近い、ページを作れるフォルダ。ゴミ箱とその中なら undefined
export const holderForNewPage = (folders: Folders, opened: string): string | undefined => {
  const takes = (id: string): boolean => {
    const role = folders[id]?.folderRole
    if (role === "book") return placedOutsideTrash(folders, id) !== undefined
    return role === "binder" ? atOutsideBinderPlace(folders, id) : holdsEntries(folders, id)
  }
  return takes(opened) ? opened : foldersOver(folders, opened).find(f => takes(f.id))?.id
}

// 作る先 into に、タイプ type のページを作るときのフォルダ: into がブックの外のバインダで、そのバインダのタイプでなければ、バインダを入れているフォルダ。ほかは into
export const pageFolderFor = (folders: Folders, into: string, type: string): string | undefined => {
  const row = folders[into]
  return row?.folderRole === "binder" && row.pageType !== type ? holderForNew(folders, into) : into
}

// フォルダ into の直下に在るエントリ entry（種類 kind）の名前が、同じフォルダのほかの物と重なっていれば、番号を付けた名前（「名前 2」から）にした書庫。重ならなければ library のまま。
// フォルダ into が無い・entry が名前を持たなければ、その断り
export function numbered(
  library: Library,
  kind: EntryKind,
  entry: string,
  into: string,
  naming: Naming,
): Library | Declined {
  if (!library.folders[into]) return { declined: `into: there is no folder ${idInText(into)}` }
  const title = freeTitleIn(library, kind, entry, into, naming)
  const next = title === undefined ? null : retitled(library, kind, entry, title, naming)
  return next ?? { declined: `${idInText(entry)} has no title to number` }
}

// ゴミ箱から戻す先のフォルダの id: 元いたフォルダから上への列 from（近い順）のうち、今も在ってゴミ箱でもその中でもない最初のフォルダ。どれも無ければ書庫ホーム
export const restoreTargetOf = (folders: Folders, from: readonly string[]): string =>
  from.find(id => folders[id] !== undefined && folders[id].folderRole !== "trash" && !inTrash(folders, id)) ?? HOME_ID

// ゴミ箱の直下のエントリ entry を戻すときに、利用者に確かめる事（entry-restore と同じ読み方で出す）: 戻すと入るフォルダの id into、元いたフォルダが今どうなっているか from
// （"here" は在って、そこへ戻る。"trashed" はゴミ箱かその中に在る、"gone" は書庫から消えた。どちらも、その上の今も在るフォルダへ戻る）、
// 入る先に同じ名前の物が在るときに番号を付けた名前 numbered（重ならなければ SAME_TITLE）と、そのとき上書きすると消える物の id replaces（無ければ REPLACES_NOTHING）と、上書きできるか overwrite（できなければ、その訳）
export interface RestorePlan {
  into: string
  from: "here" | "trashed" | "gone"
  numbered: string
  replaces: string
  overwrite: "ok" | NotOverwritten
}
export const SAME_TITLE = ""

// ゴミ箱の直下に無ければ undefined
export function restorePlanOf(library: Library, entry: string, naming: Naming): RestorePlan | undefined {
  const ref = trashRefOf(library.folders, entry)
  if (!ref) return undefined
  const into = restoreTargetOf(library.folders, ref.from)
  const was = ref.from[0]
  const back = restoredEntry(library, entry, into, naming.catalog.systemFolders)
  const free = isMoveRefusal(back) ? undefined : freeTitleIn(back, ref.kind, entry, into, naming)
  const replaces =
    (isMoveRefusal(back) ? undefined : sameTitled(back, ref.kind, entry, into, naming)?.id) ?? REPLACES_NOTHING
  const over = isMoveRefusal(back) ? back : overwritten(back, ref.kind, entry, into, replaces, naming)
  return {
    into,
    from: into === was ? "here" : was !== undefined && library.folders[was] ? "trashed" : "gone",
    numbered: free === undefined || free === titleOf(library, ref.kind, entry, naming) ? SAME_TITLE : free,
    replaces,
    overwrite: isNotOverwritten(over) ? over : "ok",
  }
}

// 上書きを選べない訳: 上書きの決まりが断る（NotOverwritten）か、認可ステップ permission が止める（ロック中など。NO_PERMISSION は、認可ステップでない訳）
export type ReplaceBlocked =
  | { by: "rule"; why: NotOverwritten }
  | { by: "permission"; permission: string | typeof NO_PERMISSION }

// 確かめた plan の上書きを選べない訳（選べれば null）。allowed は、上書きのアクションを行えるかの答え
export const replaceBlockedOf = (
  plan: Pick<RestorePlan, "overwrite">,
  allowed: { ok: true } | { ok: false; permission: string | typeof NO_PERMISSION },
): ReplaceBlocked | null =>
  plan.overwrite !== "ok"
    ? { by: "rule", why: plan.overwrite }
    : allowed.ok
      ? null
      : { by: "permission", permission: allowed.permission }

// フォルダ into の直下で、エントリ entry（種類 kind）と同じ名前を持つ、ほかのエントリ（無ければ undefined）
export function sameTitled(
  library: Library,
  kind: EntryKind,
  entry: string,
  into: string,
  naming: Naming,
): AnyEntryRef | undefined {
  const title = titleOf(library, kind, entry, naming)
  const holder = library.folders[into]
  return title === undefined || !holder ? undefined : titledIn(library, holder, title, naming, entry)
}

// 上書きできない訳: 種類が違う（kind）・前から在った方の中に上書きする物が在る（within）・
// 前から在った方が、定義が機能台帳に在るシステムフォルダ（system-folder）・同じ名前で在る物が、確かめた物と違う（changed）
export type NotOverwritten = "kind" | "within" | "system-folder" | "changed" | MoveRefusal
export const REPLACES_NOTHING = ""
export const isNotOverwritten = (v: object | NotOverwritten): v is NotOverwritten => typeof v === "string"

// 上書き: フォルダ into の直下の、エントリ entry（種類 kind）と同じ名前の物を、中身ごと書庫から消した書庫（ゴミ箱には入れない。同じ名前の物が無ければ library のまま）。
// 上書きできなければ、その訳（ロックした物は、認可ステップが行った後の確かめで止める）
// replaces は、利用者が消えると確かめた物の id（無ければ REPLACES_NOTHING）: 今 同じ名前で在る物がそれと違えば、上書きしない（changed）
export function overwritten(
  library: Library,
  kind: EntryKind,
  entry: string,
  into: string,
  replaces: string,
  naming: Naming,
): Library | NotOverwritten {
  const there = sameTitled(library, kind, entry, into, naming)
  if ((there?.id ?? REPLACES_NOTHING) !== replaces) return "changed"
  if (!there) return library
  if (there.kind !== kind) return "kind"
  if (isWithin(library.folders, entry, there.id)) return "within"
  if (isKeptSystemFolder(library.folders, there.id, naming.catalog.systemFolders)) return "system-folder"
  return removedEntry(library, there.id)
}

// 書庫 library に、フォルダ into の位置 index（言わなければ末尾）へ、id と名前 title の空のフォルダを足した書庫（id がもう在る・置けなければ null）
export function withNewFolder(
  library: Library,
  id: string,
  title: string,
  into: string,
  index?: number,
): Library | null {
  if (id in library.folders || id in library.pages) return null
  const folder: PlainFolder = { folderRole: "folder", id, title, lineup: [] }
  const made = { pages: library.pages, folders: { ...library.folders, [folder.id]: folder } }
  const next = placedEntry(made, { kind: "folder", id }, into, index)
  return isMoveRefusal(next) ? null : next
}

// 書庫 library のバインダ binder が、ページ page を入れられるか（バインダの決まり binderHolds を、
// page を入れた並びが守るか。中に page が在れば、それを除いて比べる）。入れられなければ、バインダのタイプが page のタイプと違う（binder-of-another-type）か、
// 紙か向きがそろわない（paper-differs）か
function binderTakes(
  catalog: CoreCatalog,
  { pages, folders }: Library,
  binder: string,
  page: PageMeta,
): typeof MOVES | "binder-of-another-type" | "paper-differs" {
  const to = folders[binder]
  if (to?.folderRole !== "binder" || to.pageType !== page.type) return "binder-of-another-type"
  const lineup = [...to.lineup.flatMap(r => (r.id === page.id ? [] : (pages[r.id] ?? []))), page]
  return binderHolds(catalog, { pageType: to.pageType, lineup }) ? MOVES : "paper-differs"
}

// 書庫のバインダ binder が空か（中に 1 枚も無い。バインダでなければ false）
const binderIsEmpty = (folders: Library["folders"], binder: string): boolean =>
  folders[binder]?.folderRole === "binder" && folders[binder].lineup.length === 0

// エントリ entry をフォルダ into へ動かせない訳 why（movedEntry・placedEntry などの答え）を、AI に見せる断りにした物
export function moveDeclined(why: MoveRefusal, entry: string, into: string): Declined {
  const e = idInText(entry)
  const to = idInText(into)
  switch (why) {
    case "no-entry":
      return { declined: `entry: there is no entry ${e} in the library home, a folder, a book or a binder` }
    case "no-folder":
      return { declined: `into: there is no folder ${to}` }
    case "into-itself":
      return { declined: `into: ${to} is the entry ${e} itself or inside it` }
    case "kind":
      return { declined: `into: ${to} does not hold an entry of the kind of ${e}` }
    case "past-end":
      return { declined: `index: past the end of ${to}` }
    case "same-place":
      return { declined: `entry: ${e} is at that place in ${to} already` }
    case "in-trash":
      return { declined: `entry ${e} or folder ${to} is in the trash (only the user brings entries back from it)` }
    case "in-backyard":
      return { declined: `entry ${e} or folder ${to} is in a backyard, which entries do not move in or out of` }
  }
}

// 新しいエントリ entry をフォルダ into に置けない訳 why（placedEntry・placedMade の答え。no-entry は、もう在るという訳）を、AI に見せる断りにした物
export const placeDeclined = (why: MoveRefusal, entry: string, into: string): Declined =>
  why === "no-entry"
    ? { declined: `the new entry's id ${idInText(entry)} is in the library already` }
    : moveDeclined(why, entry, into)

// フォルダ into の直下の、エントリ entry と同じ名前の物を上書きできない訳 why（overwritten の答え）を、AI に見せる断りにした物。replaces は確かめた物の id
export function overwriteDeclined(why: NotOverwritten, entry: string, into: string, replaces: string): Declined {
  const to = idInText(into)
  switch (why) {
    case "changed":
      return {
        declined:
          replaces === REPLACES_NOTHING
            ? `replaces: not given, but ${to} has an entry with the same title as ${idInText(entry)} now`
            : `replaces: ${idInText(replaces)} is not the entry with the same title as ${idInText(entry)} in ${to} now`,
      }
    case "kind":
      return {
        declined: `the entry with the same title as ${idInText(entry)} in ${to} is of another kind, so it is not replaced`,
      }
    case "within":
      return {
        declined: `${idInText(entry)} is inside the entry with the same title in ${to}, so that is not replaced`,
      }
    case "system-folder":
      return {
        declined: `the entry with the same title as ${idInText(entry)} in ${to} is a system folder, which is not replaced`,
      }
    default:
      return moveDeclined(why, entry, into)
  }
}
