// 参照エントリ: ブックの並びに置く、ほかの所のページ（バインダの外の物）かバインダを id で指す 1 つ。中身・名前・設定を持たず、指す先を見るだけで描く。
// 参照エントリは、指す先が書庫に在る限り残る（ゴミ箱・読めない物のフォルダに居る間も残り、描く所が無いと見せる）。
// 指す先が完全に消されたときと、指す先が参照エントリを置いたブックの中に入ったとき、指す先のページがバインダに入ったときは、書庫を変えた書き込みと同じ書き込みで、仕組みが消す

import { NO_PAGE, referencesOf, shownLineupOf } from "./book"
import { inBackyard, placeOf } from "./entries"
import {
  type BinderFolder,
  type BookFolder,
  type BookLineupRef,
  type Folder,
  type Folders,
  isHiddenPage,
  isUnreadableRole,
  type Library,
  type PageRow,
} from "./folders"
import { foldersOver, hiddenOnlyBinder, isAbsent } from "./folders-tree"
import type { ReferenceEntry, StageLineup } from "./schema/book"

// 参照エントリ ref が指す物: 書庫に在り、見える所（ゴミ箱・読めない物のフォルダの外）に居て、無い物（isAbsent。隠しページ・中が隠しページだけのブックの外のバインダ）でない指す先（ページかバインダの行。バインダの並びは見せる並び shownLineupOf）。
// 見えない所に居るか、隠しページか、無ければ UNSEEN（ゴミ箱の中・隠しページなら戻り得るので、参照エントリは残る）
export const UNSEEN = "unseen"
export type ReferenceTarget = { kind: "page"; page: PageRow } | { kind: "binder"; binder: BinderFolder }
export function targetInSight(library: Library, ref: ReferenceEntry): ReferenceTarget | typeof UNSEEN {
  const found = targetOf(library, ref)
  if (found === undefined || !inSight(library.folders, ref.of.id) || isAbsent(library, ref.of.id)) return UNSEEN
  return found.kind === "binder" ? { kind: "binder", binder: shownLineupOf(found.binder, library.pages) } : found
}

// id の物が、書庫の見える所（ゴミ箱・読めない物のフォルダの外）に置かれているか（ページの中身を持たない所でも読める）
export function inSight(folders: Folders, id: string): boolean {
  const over = foldersOver(folders, id)
  return over.length > 0 && !over.some(f => f.folderRole === "trash" || isUnreadableRole(f.folderRole))
}

// 参照エントリ ref の指す先の行（どこに居ても。ゴミ箱の中なども。書庫の表に無ければ undefined）
export function targetOf({ pages, folders }: Library, ref: ReferenceEntry): ReferenceTarget | undefined {
  const row = ref.of.kind === "page" ? pages[ref.of.id] : undefined
  if (row !== undefined) return { kind: "page", page: row }
  const binder = ref.of.kind === "binder" ? folders[ref.of.id] : undefined
  return binder?.folderRole === "binder" ? { kind: "binder", binder } : undefined
}

// 参照エントリ ref が、ブック book の並びに残れるか: 指す先が書庫に在り（ゴミ箱の中なども）、そのブックの中に居ず、ページならバインダに入っていない
const stays = (library: Library, book: string, ref: ReferenceEntry): boolean =>
  targetOf(library, ref) !== undefined && liesApart(library.folders, book, ref.of)

// of が、ブック book の中に居ず、ページならバインダに入っていない（どこに居るかはフォルダの並びで見る）
function liesApart(folders: Folders, book: string, of: ReferenceEntry["of"]): boolean {
  const over = foldersOver(folders, of.id)
  return !over.some(f => f.id === book) && (of.kind === "binder" || over[0]?.folderRole !== "binder")
}

// 書庫 library で、残れない参照エントリを並びから外したブックのフォルダの変わり（どのブックにも外す物が無ければ空）
export function deadReferences(library: Library): Readonly<Record<string, Folder>> {
  const out: Record<string, Folder> = {}
  for (const f of Object.values(library.folders as Folders)) {
    if (f.folderRole !== "book" || !f.lineup.some(r => r.kind === "reference")) continue
    const lineup = f.lineup.filter(r => r.kind !== "reference" || stays(library, f.id, r))
    if (lineup.length !== f.lineup.length) out[f.id] = { ...f, lineup } satisfies BookFolder
  }
  return out
}

// ブック was を now に替えた書庫 library で、now が新しく置いた参照エントリが、どれも指す先を描ける（書庫に在り、ゴミ箱・読めない物のフォルダに無く、このブックの中に無く、
// ページならバインダに入っていない）か。置くブックも書庫の見える所に在る。バックヤードの中のブックには置けず、バックヤードの中の物は指せない
export function newReferencesHold(library: Library, was: StageLineup, now: StageLineup): boolean {
  const before = new Set(referencesOf(was).map(r => r.id))
  return referencesOf(now).every(r => before.has(r.id) || placeable(library, now.id, r))
}

// ブック was を now に替えた書庫 library で、now が新しく置いた参照エントリのうち、指す先の行が library に無い物の、指す先の id
// （常駐は渡していない行を足して行い直す。足せなければ断る）
export function unreadTargets(library: Library, was: StageLineup, now: StageLineup): readonly string[] {
  const before = new Set(referencesOf(was).map(r => r.id))
  return referencesOf(now)
    .filter(r => !before.has(r.id) && !(r.of.id in library.pages) && !(r.of.id in library.folders))
    .map(r => r.of.id)
}

// ブック book に、ref を新しく置いて描けるか（newReferencesHold の 1 つ分）
const placeable = (library: Library, book: string, ref: ReferenceEntry): boolean =>
  holdsNewReference(library.folders, book) &&
  referableTarget(library.folders, ref.of) &&
  !hiddenTarget(library, ref.of.id) &&
  liesApart(library.folders, book, ref.of) &&
  targetOf(library, ref) !== undefined

// book が、参照エントリを新しく置けるブックか: 書庫の見える所に在り、バックヤードの外のブック（フォルダの表だけで読む）
export function holdsNewReference(folders: Folders, book: string): boolean {
  return folders[book]?.folderRole === "book" && inSight(folders, book) && !inBackyard(folders, book)
}

// of が、参照エントリで新しく指せる物か: フォルダの並びに of の種類で在り、書庫の見える所に居て、バックヤードの外に居て、
// ページならバインダに入っていない（置くブックとの関係は見ない。フォルダの表だけで読む）
export const referableTarget = (folders: Folders, of: ReferenceEntry["of"]): boolean =>
  targetCheck(folders, of) === REFERABLE

// ブック book に、of を指す参照エントリを置けるか: 新しく置いた物に newReferencesHold が求める事を満たし、of を指す参照エントリをまだ持たない
export const referable = (library: Library, book: string, of: ReferenceEntry["of"]): boolean =>
  referenceCheck(library, book, of) === REFERABLE

// referable を、フォルダの表だけで答える（書庫の画面のコマンドとビューが、参照エントリを置くために選んでいる間に選べる行を決める。ページの行を持たないので、
// ページはフォルダの並びに在れば在ると見る）
export const referableIn = (folders: Folders, book: string, of: ReferenceEntry["of"]): boolean =>
  referenceCheckIn(folders, book, of) === REFERABLE

// referable などの答えの訳: 置ける（REFERABLE）か、置けない訳。
// not-book は book がブックでない、book-out-of-sight は book がゴミ箱か読めない物のフォルダに居る、book-in-backyard は book がバックヤードに居る、
// referred-already は book が of を指す参照エントリをもう持つ、no-target は of の種類でフォルダの並びに無いか、隠しページ（referenceCheck だけが見る）、target-out-of-sight は of がゴミ箱か読めない物のフォルダに居る、
// target-in-backyard は of がバックヤードに居る、page-in-binder は of がバインダの中のページ、inside-book は of が book の中に居る、target-unread は of の行が書庫の表に無い
export const REFERABLE = "referable"
export type NotReferable =
  | "not-book"
  | "book-out-of-sight"
  | "book-in-backyard"
  | "referred-already"
  | "no-target"
  | "target-out-of-sight"
  | "target-in-backyard"
  | "page-in-binder"
  | "inside-book"
  | "target-unread"

// id の指す先が、隠しページか、中が隠しページだけのブックの外のバインダか（どちらも無い物として扱う）
const hiddenTarget = (library: Library, id: string): boolean =>
  isHiddenPage(library.pages[id]) || hiddenOnlyBinder(library, id)

// referenceCheck の訳のうち、置く先のブックの訳
const BOOK_REASONS: ReadonlySet<string> = new Set<NotReferable>(["not-book", "book-out-of-sight", "book-in-backyard"])

// referable と同じ決まりで、置けるなら REFERABLE、置けなければ当たった訳（隠しページを指すなら、無い物と同じ no-target）
export function referenceCheck(
  library: Library,
  book: string,
  of: ReferenceEntry["of"],
): typeof REFERABLE | NotReferable {
  const why = referenceCheckIn(library.folders, book, of)
  // 隠しページは無い物なので、ブックの訳のほかは、無い物と同じ訳にする（隠しページが在ることを漏らさない）
  if (hiddenTarget(library, of.id) && !BOOK_REASONS.has(why)) return "no-target"
  if (why !== REFERABLE) return why
  return targetOf(library, { kind: "reference", id: "", of }) === undefined ? "target-unread" : REFERABLE
}

// referableIn と同じ決まりで、置けるなら REFERABLE、置けなければ当たった訳
export function referenceCheckIn(
  folders: Folders,
  book: string,
  of: ReferenceEntry["of"],
): typeof REFERABLE | NotReferable {
  const holder = folders[book]
  if (holder?.folderRole !== "book") return "not-book"
  if (!inSight(folders, book)) return "book-out-of-sight"
  if (inBackyard(folders, book)) return "book-in-backyard"
  if (holder.lineup.some(r => r.kind === "reference" && r.of.id === of.id)) return "referred-already"
  const target = targetCheck(folders, of)
  if (target !== REFERABLE) return target
  return foldersOver(folders, of.id).some(f => f.id === book) ? "inside-book" : REFERABLE
}

// referableTarget と同じ決まりで、指せるなら REFERABLE、指せなければ当たった訳
function targetCheck(
  folders: Folders,
  of: ReferenceEntry["of"],
): typeof REFERABLE | "no-target" | "target-out-of-sight" | "target-in-backyard" | "page-in-binder" {
  if (placeOf(folders, of.id)?.ref.kind !== of.kind) return "no-target"
  if (!inSight(folders, of.id)) return "target-out-of-sight"
  if (inBackyard(folders, of.id)) return "target-in-backyard"
  return of.kind === "binder" || foldersOver(folders, of.id)[0]?.folderRole !== "binder" ? REFERABLE : "page-in-binder"
}

// 参照エントリ ref を開いて見せるページの id: ページを指すならそのページ、バインダを指すなら、選んだページ chosen（そのバインダに無ければ最初のページ）。
// 指す先が見えない・空のバインダなら NO_PAGE
export function referencePage(library: Library, ref: ReferenceEntry, chosen: string): string {
  const found = targetInSight(library, ref)
  if (found === UNSEEN) return NO_PAGE
  if (found.kind === "page") return found.page.id
  const ids = found.binder.lineup.map(p => p.id)
  return ids.includes(chosen) ? chosen : (ids[0] ?? NO_PAGE)
}

// ブック book のフォルダの、参照エントリも入れた並び（ブックでなければ空）
export function bookLineupOf(folders: Folders, book: string): readonly BookLineupRef[] {
  const f = folders[book]
  return f?.folderRole === "book" ? f.lineup : NO_LINEUP
}
const NO_LINEUP: readonly BookLineupRef[] = []
