// 書庫が対象のアクションの、行う前に問う相手と確かめ（backyardPage で名乗るページが 1 枚に決まるか）と、行った後の確かめ（守らせること・整え・システムフォルダ・バックヤード・名前の重なりと書庫の形の決まり）

import { isUser } from "./actor"
import { keepsTypesIn, outsideHolds } from "./book"
import type { LibraryPageRows } from "./changes"
import type { CoreCatalog } from "./core-catalog"
import type { ActionContext, ActionDef, Declined } from "./def/action"
import type { PlaceEntry, PlaceEntryKind, PlaceFolder, PlacePermissionCheck } from "./def/permission"
import {
  type AnyLibraryScope,
  backyardPagesNamed,
  type EntryWhere,
  type LibraryTargets,
  type Where,
} from "./def/permission-scope"
import { binnedBetween, type EntryKind, isWithin } from "./entries"
import { titleClashes } from "./entry-titles"
import {
  containedRefsOf,
  type Folder,
  type Folders,
  homeOrFolderHolds,
  isOpenRole,
  type Library,
  type PageMeta,
  type PageRow,
  TRASH_ID,
} from "./folders"
import { bookMetaOf, libraryOf } from "./folders-books"
import {
  bookIdOf,
  foldersOver,
  inTrash,
  isKeptSystemFolder,
  permissionFoldersOf,
  systemFolderOf,
  systemFoldersInOrder,
} from "./folders-tree"
import { shownBetween } from "./hidden-library"
import { idInText } from "./id-in-text"
import type { AskedPage, AskedPlace } from "./inspect"
import { broken, brokenPage, brokenPlace, followedOnly, makesBookIn, normalizedPage } from "./mediator"
import {
  backyardEntriesBetween,
  librarySettles,
  outsidePagesSettle,
  pageChecksBetween,
  placeChangeOf,
} from "./perform-checks"
import {
  brokenResult,
  type NoPage,
  PAGE_TYPE_KEPT,
  type Refused,
  type RefusedWith,
  refusedForUserOnly,
  refusedInBackyard,
  refusedWith,
  titleTaken,
} from "./perform-refusals"
import { deadReferences, newReferencesHold } from "./references"
import type { BinderMeta, Book, BookMeta, ReferenceEntry, StageLineup } from "./schema/book"

// 書庫が対象のアクションの、行う前に問う相手: ブック book とその中の所 where か、ページそのもの（ブックの外のページか作るページ。core/inspect.ts の AskedPage）か、
// 置き場所（書庫のフォルダに入れる・作る物。core/inspect.ts の AskedPlace）
export type LibraryAsk = { book: BookMeta; where: Where } | { page: AskedPage } | { place: AskedPlace }
// エントリから出した問う相手（ブックは id）
type EntryAsk = { book: string; where: Where } | { page: AskedPage } | { place: AskedPlace }

// 置き場所の問いと確かめに見せる、フォルダ id とその上の書庫のフォルダの列（近い順）。id が書庫のフォルダ（書庫ホーム・フォルダ）でないか、ゴミ箱の中なら none
function placeFoldersOf(folders: Folders, id: string): readonly PlaceFolder[] | "none" {
  const row = folders[id]
  if (!isPlaceFolder(row) || inTrash(folders, id)) return "none"
  const over = foldersOver(folders, id)
  return over.every(isPlaceFolder) ? [row, ...over] : "none"
}
const isPlaceFolder = (row: Folder | undefined): row is PlaceFolder =>
  row?.folderRole === "home" || row?.folderRole === "folder"

// 書庫 folders のエントリ id の直の入れ物の id（無ければ undefined）
const holderOf = (folders: Folders, id: string): string | undefined => foldersOver(folders, id)[0]?.id

// エントリ entry を、フォルダ into に入れる・作るときの置き場所の問い（into が書庫のフォルダでなければ、問わない）
function placeAsk(library: Library, into: string, entry: PlaceEntry): EntryAsk[] {
  const over = placeFoldersOf(library.folders, into)
  return over === "none" ? [] : [{ place: { into: over, entry } }]
}

// 書庫 library のエントリ id の種類（表に無ければ undefined）
function entryKindOf(library: Library, id: string): EntryKind | undefined {
  if (id in library.pages) return "page"
  const role = library.folders[id]?.folderRole
  return role === "book" ? "book" : role === "binder" ? "binder" : role === "folder" ? "folder" : undefined
}

// 書庫 library のエントリ id の、置き場所の問いと確かめに見せる種類（ページならタイプも。表に無ければ undefined）
function placeKindOf(library: Library, id: string): PlaceEntryKind | undefined {
  const page = library.pages[id]
  if (page) return { kind: "page", pageType: page.type }
  const kind = entryKindOf(library, id)
  return kind === undefined || kind === "page" ? undefined : { kind }
}

// 名指したエントリ entry の、置き場所の問い: 動かす（place）なら動かす先 into（今の直の入れ物と同じなら問わない）、写す（copy）なら写す先 into（無ければ今の直の入れ物）
function entryPlaceAsks(library: Library, entry: string, how: EntryWhere, into?: string): EntryAsk[] {
  const kind = placeKindOf(library, entry)
  if (kind === undefined) return []
  const holder = holderOf(library.folders, entry)
  if (how === "copy") {
    const at = into ?? holder
    return at === undefined ? [] : placeAsk(library, at, { ...kind, made: "new" })
  }
  if (how !== "place" || into === undefined || into === holder) return []
  return placeAsk(library, into, { ...kind, id: entry })
}

// 書庫 library のブックの外のページ id を、エントリの変え方 how で問う相手（表に無いページには問わない）
function outsidePageAsk(library: Library, id: string, how: EntryWhere): EntryAsk[] {
  const row = library.pages[id]
  if (!row) return []
  return [{ page: { page: row, folders: permissionFoldersOf(library.folders, id), where: { entry: how } } }]
}

// 書庫が対象のアクションが名指したエントリ entry を where のとおりに変えるとき、行う前に問う相手:
// ブックならそのブック、フォルダなら中のブックの全部と、中のブックの外のページの全部（名前だけ・複製だけ・ロックだけなら、どれにも問わない）、ブックの中のページ・バインダなら、そのブックのそのエントリ
// （動かす・名前を変える・ロックを掛け外しする・隠しページにする・戻すなら、その印 entriesChange を添える）、ブックの外のページならそのページ、ブックの外のバインダなら中のページの全部（名前だけ・複製だけ・設定の項目の値だけ・ロックだけなら問わない）。
// フォルダは、設定の項目の値だけなら、どれにも問わない（フォルダは設定の項目の値を持たない）。
// ブックの外のページには、エントリの変え方をそのまま where の entry に添える。into（動かす先か写す先のフォルダ）がほかのブックかその中なら、そのブックにも、入るエントリとして問う
// 写す（copy）で、into がほかの所なら、元のブックには問わない（元は変わらない）
function asksOfEntry(library: Library, entry: string, how: EntryWhere, into?: string): EntryAsk[] {
  const where: Where = how === "all-pages" ? { allPages: true } : how === "place" ? { place: true } : {}
  const row = library.folders[entry]
  const from = row?.folderRole === "book" ? entry : bookIdOf(library.folders, entry)
  const to =
    into === undefined
      ? undefined
      : library.folders[into]?.folderRole === "book"
        ? into
        : bookIdOf(library.folders, into)
  // 中身ごと変えるページは、そのページを丸ごと変える所で問う
  const whole = how === "all-pages" && library.pages[entry] !== undefined
  const asked = (book: string) => ({
    book,
    where: whole
      ? ({ page: entry } as Where)
      : ({
          entries: [entry],
          ...(how === "place" || how === "title" || how === "lock" || how === "hide" ? { entriesChange: how } : {}),
        } as Where),
  })
  const enters = to !== undefined && to !== from && row?.folderRole !== "book" ? [asked(to)] : []
  if (row?.folderRole === "book") return how === "copy" ? [] : [{ book: entry, where }]
  if (row && isOpenRole(row.folderRole)) {
    if (how === "title" || how === "copy" || how === "settings" || how === "lock") return []
    const books = Object.values(library.folders).flatMap(f =>
      f.folderRole === "book" && isWithin(library.folders, f.id, entry) ? [{ book: f.id, where }] : [],
    )
    const pages = Object.keys(library.pages).flatMap(id =>
      bookIdOf(library.folders, id) === undefined && isWithin(library.folders, id, entry)
        ? outsidePageAsk(library, id, how)
        : [],
    )
    return [...books, ...pages]
  }
  // ほかの所へ写すなら、元のブックは変わらない
  const copiedOut = how === "copy" && into !== undefined && to !== from
  if (from !== undefined) return copiedOut ? enters : [asked(from), ...enters]
  if (row?.folderRole === "binder")
    return how === "title" || how === "copy" || how === "settings" || how === "lock"
      ? enters
      : [...row.lineup.flatMap(p => outsidePageAsk(library, p.id, how)), ...enters]
  return [...outsidePageAsk(library, entry, how), ...enters]
}

// 作るページを問う、タイプ type のページメタ（問うためだけの物。紙と向きはタイプの規定の既定）。タイプが機能台帳に無ければ undefined
function newPageOf(catalog: CoreCatalog, type: string): PageMeta | undefined {
  const def = catalog.pageTypes.get(type)
  if (!def) return undefined
  return {
    kind: "page",
    id: "new-page",
    type: def.id,
    title: "new page",
    paper: def.paper.default,
    orientation: def.paper.orientation,
  }
}

// 書庫が対象のアクションが変える物 targets（許可スコープから出した物）を、書庫 library で行う前に問う相手の並び（書庫に無いブックには問わない。
// 作るブックは空のブック NEW_BOOK、作るページはそのタイプのページメタで問う）
export function libraryAsksOf(catalog: CoreCatalog, library: Library, targets: LibraryTargets): LibraryAsk[] {
  const pages = (targets.pages ?? []).flatMap((p): EntryAsk[] => {
    const into =
      p.into === undefined
        ? undefined
        : library.folders[p.into]?.folderRole === "book"
          ? p.into
          : bookIdOf(library.folders, p.into)
    if (into !== undefined) return [{ book: into, where: { creates: p.creates } }]
    const made = newPageOf(catalog, p.creates)
    const placed =
      p.into === undefined ? [] : placeAsk(library, p.into, { kind: "page", pageType: p.creates, made: "new" })
    return made ? [{ page: { page: made, folders: [] } }, ...placed] : placed
  })
  const named: EntryAsk[] = [
    ...targets.books,
    ...(targets.entries ?? []).flatMap(e => [
      ...asksOfEntry(library, e.entry, e.where, e.into),
      ...entryPlaceAsks(library, e.entry, e.where, e.into),
    ]),
    ...pages,
    ...targets.creates.flatMap(c =>
      c.into === undefined ? [] : placeAsk(library, c.into, { kind: c.kind, made: "new" }),
    ),
  ]
  const found = named.flatMap((a): LibraryAsk[] => {
    if (!("book" in a)) return [a]
    // 名指したブックだけを、ブックメタで組む（書庫の全部のブックは組まない。中身を持っていないブックにも問う）
    const book = bookMetaOf(library, a.book)
    return book ? [{ book, where: a.where }] : []
  })
  return targets.creates.some(c => c.kind === "book") ? [...found, { book: NEW_BOOK, where: {} }] : found
}

// ブックが対象のアクションを、ブックの外のバインダ binder（中のページごと）に行う前に問う相手: アクションが変える所 where（許可スコープから出した所。分からなければ無い）を、
// ページそのものに直す。丸ごと変えるページ（page）と、どのページも変える（allPages）・バインダをエントリとして名指した（entries にバインダの id）ときの中のページの全部は、そのページで問う。
// エントリとして名指したページ（動かす・複製する。そのページの中身は変えない）は、置き場所だけを変える物として問い、作るページは、そのタイプのページメタで問う。
// 所が無いか、名指した物がバインダの中に無ければ、何にも問わない。folders は、中のページの認可ステップに見せるフォルダの列（どのページも同じ。core/folders-tree.ts の permissionFoldersOf）
export function binderAsksOf(
  catalog: CoreCatalog,
  binder: BinderMeta,
  folders: readonly Folder[],
  where: Where | undefined,
): AskedPage[] {
  if (!where) return []
  const asked = (id: string, at?: AskedPage["where"]): AskedPage[] => {
    // バインダ背景のページも、そのページそのもので問う
    const page = binder.lineup.find(p => p.id === id) ?? (binder.background?.id === id ? binder.background : undefined)
    return page ? [{ page, folders: [...folders], ...(at ? { where: at } : {}) }] : []
  }
  const all = (): AskedPage[] => binder.lineup.flatMap(p => asked(p.id))
  if (where.allPages) return all()
  const made = where.creates === undefined ? undefined : newPageOf(catalog, where.creates)
  return [
    ...(where.page === undefined ? [] : asked(where.page, where.ids ? { ids: where.ids } : undefined)),
    ...(where.entries ?? []).flatMap(e => (e === binder.id ? all() : asked(e, { entry: "place" }))),
    ...(made ? [{ page: made, folders: [] }] : []),
  ]
}

// 書庫 library の、ゴミ箱かその中に無いページの行
const pagesOutsideTrash = (library: Library): Library["pages"] =>
  Object.fromEntries(Object.entries(library.pages).filter(([id]) => !inTrash(library.folders, id)))

// 書庫が対象のアクションの結果で、変わったブック・無くなったブック・増えたブックと、ブックの外で変わったページ・ブックとの間を出入りしたページ（pageChecksBetween）の
// どれかが守っていなければ、守らせたステップの id と、そのブックの id（増えたブックとページなら無い）
// was と now は、行う前と後の書庫（置き場所が変わったブックは、値が変わらなくても確かめる。フォルダごとゴミ箱に出入りしたときの、中のブックも）。
// by が "follow" なら、フォローステップが応じた変わり（バックヤードの中に行う事）で、followed を持つステップだけをかける。
// 認可ステップには、前と後のどちらかで隠しページの物を、どちらからも除いて見せる（shownBetween。隠す・戻すのは無い物の変わりで、守らせることの外）
export function brokenIn(
  given: ActionContext,
  action: ActionDef,
  wholeWas: Library,
  wholeNow: Library,
  by: "action" | "follow" = "action",
): { permission: string; book?: string; page?: string } | null {
  const ctx = by === "action" ? given : followedOnly(given)
  const [was, now] = shownBetween(wholeWas, wholeNow)
  const before = libraryOf(was)
  const after = libraryOf(now)
  const binned = binnedBetween(was, now)
  // ブックの間か外と動いたページを、足した・消したでなく、動いた物として渡す（ゴミ箱との出し入れは、足した・消した物のまま）
  const rows: LibraryPageRows = { was: pagesOutsideTrash(was), now: pagesOutsideTrash(now) }
  for (const b of Object.values(before)) {
    const place = after[b.id] ? placeChangeOf(was, now, b.id, binned) : "same"
    const id =
      b === after[b.id] && place === "same"
        ? null
        : broken(ctx, action, b, after[b.id], backyardEntriesBetween(was.folders, b.id, now.folders, b.id), place, rows)
    if (id) return { permission: id, book: b.id }
  }
  for (const b of Object.values(after)) {
    const made = inTrash(now.folders, b.id) ? "trashed" : "same"
    const id =
      b.id in before
        ? null
        : broken(
            ctx,
            action,
            undefined,
            b,
            backyardEntriesBetween(was.folders, undefined, now.folders, b.id),
            made,
            rows,
          )
    if (id) return { permission: id }
  }
  // 中へ入ったページから土台が消した値は、アクションが変えた事に数えない（行う前のページも、消した姿で比べる）
  const entered = rowsLosingOutermostSettings(ctx.catalog, was, { pages: was.pages, folders: now.folders }).pages
  for (const page of pageChecksBetween({ pages: { ...was.pages, ...entered }, folders: was.folders }, now)) {
    const id = brokenPage(ctx, action, page)
    const held = page.before?.id
    if (id) return { permission: id, ...(held === undefined ? {} : { page: held }) }
  }
  for (const c of placeChecksBetween(was, now)) {
    const id = brokenPlace(ctx, action, c)
    if (id) return { permission: id }
  }
  return null
}

type PlaceCheck = Omit<PlacePermissionCheck, "kind" | "action" | "actor">

// 書庫が was から now に変わる間の、置き場所の確かめ（直の入れ物が変わった・増えたエントリごと。前も後も書庫のフォルダの外なら入れない）
export function placeChecksBetween(was: Library, now: Library): PlaceCheck[] {
  const ids = new Set([
    ...Object.keys(was.pages),
    ...Object.keys(now.pages),
    ...Object.keys(was.folders),
    ...Object.keys(now.folders),
  ])
  return [...ids].flatMap(id => {
    const from = holderOf(was.folders, id)
    const to = holderOf(now.folders, id)
    const kind = placeKindOf(now, id) ?? placeKindOf(was, id)
    if (from === to || kind === undefined) return []
    const before = from === undefined ? "none" : placeFoldersOf(was.folders, from)
    const after = to === undefined ? "none" : placeFoldersOf(now.folders, to)
    return before === "none" && after === "none" ? [] : [{ entry: { ...kind, id }, before, after }]
  })
}

// 書庫が対象のアクションが返した書庫 after の、変わったページ（ブックの中でも外でも）を 1 枚ずつ、行う前の書庫 was の同じページと比べて整え、
// 残れなくなった参照エントリを外した書庫（どれかが整えられなければその断り、新しく置いた参照エントリが置けない物ならアクションの作りの間違いの断り）
export function normalizedLibrary(
  catalog: CoreCatalog,
  action: ActionDef,
  was: Library,
  after: Library,
): Library | Declined {
  const tidied: Record<string, PageRow> = {}
  for (const [id, row] of Object.entries(after.pages)) {
    const prev = was.pages[id]
    if (row === prev) continue
    const done = normalizedPage(catalog, action, prev, row)
    if ("declined" in done) return done
    if (done !== row) tidied[id] = done as PageRow
  }
  const kept = Object.keys(tidied).length === 0 ? after : { ...after, pages: { ...after.pages, ...tidied } }
  for (const row of Object.values(kept.folders)) {
    if (row.folderRole !== "book" || row === was.folders[row.id]) continue
    const prev = was.folders[row.id]
    if (!newReferencesHold(kept, referencesIn(row.id, prev), referencesIn(row.id, row)))
      return { declined: brokenResult(action.id, "the shape of the library").detail }
  }
  // 残れなくなった参照エントリ（指す先を完全に消した・指す先が置いたブックに入った）は、同じ書き込みで外す
  const dead = deadReferences(kept)
  const done = Object.keys(dead).length === 0 ? kept : { ...kept, folders: { ...kept.folders, ...dead } }
  const lost = rowsLosingOutermostSettings(catalog, was, done)
  if (Object.keys(lost.pages).length === 0 && Object.keys(lost.folders).length === 0) return done
  return { pages: { ...done.pages, ...lost.pages }, folders: { ...done.folders, ...lost.folders } }
}

// ブックのフォルダ folder（id の行。無いかブックでなければ空）の、参照エントリだけの並び（newReferencesHold に渡す）
function referencesIn(id: string, folder: Folder | undefined): StageLineup {
  const lineup =
    folder?.folderRole === "book" ? folder.lineup.filter((r): r is ReferenceEntry => r.kind === "reference") : []
  return { id, lineup }
}

// 書庫が was から after に変わる間に、ブックかバインダの中へ入って、ステージエントリが持つ設定の項目の値を失う行（並びが変わったブック・バインダの中のページと、ブックの中のバインダ。
// 値を消した姿で返す。その値を持つのはステージエントリだけ。機能台帳に無い項目の値は残す）
export function rowsLosingOutermostSettings(
  catalog: CoreCatalog,
  was: Library,
  after: Library,
): { pages: Record<string, PageRow>; folders: Record<string, Folder> } {
  const pages: Record<string, PageRow> = {}
  const folders: Record<string, Folder> = {}
  for (const row of Object.values(after.folders)) {
    if (row === was.folders[row.id] || (row.folderRole !== "book" && row.folderRole !== "binder")) continue
    for (const ref of row.lineup) {
      const page = ref.kind === "page" ? after.pages[ref.id] : undefined
      const binder = ref.kind === "binder" ? after.folders[ref.id] : undefined
      const pageNow = page && withoutOutermostSettings(catalog, page as PageRow & { settings?: object })
      if (page && pageNow !== page) pages[page.id] = pageNow as PageRow
      const binderNow = binder?.folderRole === "binder" ? withoutOutermostSettings(catalog, binder) : binder
      if (binder && binderNow !== binder) folders[binder.id] = binderNow as Folder
    }
  }
  return { pages, folders }
}

// 行 row から、ステージエントリが持つ設定の項目の値を消した行（1 つも持たなければ row のまま）
function withoutOutermostSettings<T extends { settings?: object }>(catalog: CoreCatalog, row: T): T {
  const own = row.settings as Readonly<Record<string, unknown>> | undefined
  const held = (id: string) => catalog.settings.get(id)?.holder === "outermost"
  if (!own || !Object.keys(own).some(held)) return row
  const rest = Object.fromEntries(Object.entries(own).filter(([k]) => !held(k)))
  const { settings: _, ...fields } = row
  return (Object.keys(rest).length === 0 ? fields : { ...fields, settings: rest }) as T
}

// 書庫が was から now に変わる間に、システムフォルダの決まりを守るか: 行う前から在るフォルダの行の印（systemFolder）は変わらない（付けも外しもしない）。
// 印の付いた行を足せるのは、印の定義が機能台帳に在るときだけ。定義が機能台帳に在る印の行は、ゴミ箱の外に在れば、ゴミ箱に入れず消さない
// 決めた順（systemFoldersInOrder）に並んでいた書庫ホームのシステムフォルダは、行った後も順どおりに並ぶ（並んでいなかった書庫では見ない。並べ直すのは core/library-settle.ts）。
// （定義の無い間は、ゴミ箱に入れられる。いくつ在ってよいか・どこに在るかは、木の決まり treeHolds が見る）
function systemFoldersKept(catalog: CoreCatalog, was: Library, now: Library): boolean {
  for (const [id, f] of Object.entries(now.folders)) {
    const before = was.folders[id]
    const mark = systemFolderOf(f)
    if (before ? systemFolderOf(before) !== mark : mark !== undefined && !catalog.systemFolders.has(mark)) return false
  }
  if (
    systemFoldersInOrder(was.folders, catalog.systemFolders) &&
    !systemFoldersInOrder(now.folders, catalog.systemFolders)
  )
    return false
  return Object.keys(was.folders).every(
    id =>
      !isKeptSystemFolder(was.folders, id, catalog.systemFolders) ||
      (now.folders[id] !== undefined && !inTrash(now.folders, id)),
  )
}

// 作るブックを認可ステップに問うときの、空のブック（問うためだけの物）
export const NEW_BOOK: Book = { id: "new-book", title: "new book", lineup: [] }

// バックヤードの中（何段下でも）に在る物の id → そのバックヤードの行の id
function backyardsOver(folders: Folders): ReadonlyMap<string, string> {
  const over = new Map<string, string>()
  const add = (holder: Folder, yard: string) => {
    for (const { id } of containedRefsOf(holder)) {
      if (over.has(id)) continue
      over.set(id, yard)
      const inner = folders[id]
      if (inner) add(inner, yard)
    }
  }
  for (const row of Object.values(folders)) if (row.folderRole === "backyard") add(row, row.id)
  return over
}

// 書庫が was から now に変わる間に、バックヤードの決まりを守らない訳（守れば null）: バックヤードに在るブックは名前を変えない（持ち主は名前でなく workKey で引く）。
// 中のブックを消さず、中の物（ブックの中のページとバインダも）を外へ出さず（ゴミ箱へも）、ほかの所の物を中へ入れない（ブックを消すのは、フォローステップと core の片付け。画面の履歴の置き直し restores は、作ったブックを消す戻しがあるので、消してよい）。
// バックヤードに新しく作るブックは、そのバックヤードの持ち主のプラグインのアクションだけが作る（読めない物のフォルダから戻す物は、前から在るので作るでない）。
// 定義に othersMakeBooks を書いたバックヤードには、ほかのプラグインのアクションも作れる
export function backyardBreach(catalog: CoreCatalog, action: ActionDef, was: Library, now: Library): string | null {
  if (was.folders === now.folders) return null
  const heldBefore = backyardsOver(was.folders)
  const heldAfter = backyardsOver(now.folders)
  const stays = (id: string) => now.pages[id] !== undefined || now.folders[id] !== undefined
  for (const [id, yard] of heldBefore) {
    if (stays(id)) {
      if (heldAfter.get(id) !== yard) return "what is in a backyard cannot be moved out of it"
    } else if (was.folders[id]?.folderRole === "book" && action.restores !== true)
      return "a book in a backyard is not deleted by an action"
  }
  for (const id of heldAfter.keys())
    if (!heldBefore.has(id) && (was.pages[id] !== undefined || was.folders[id] !== undefined))
      return "what is elsewhere cannot be moved into a backyard"
  for (const row of Object.values(now.folders)) {
    if (row.folderRole !== "backyard") continue
    for (const ref of row.lineup) {
      const before = was.folders[ref.id]
      if (!before) {
        if (!makesBookIn(catalog, row.backyard, action.id))
          return "only the plugin that owns a backyard makes books in it"
        continue
      }
      const after = now.folders[ref.id]
      if (before.folderRole === "book" && after?.folderRole === "book" && after.title !== before.title)
        return "a book in a backyard cannot be renamed"
    }
  }
  return null
}

// 書庫が was から now に変わる間に、利用者だけができる消し方・出し方をした訳（しなければ null）: ゴミ箱の外の、書庫ホームかフォルダの直下の物を、ゴミ箱に入れずに消す・
// ゴミ箱の中の物（何段下でも）を、消すか外へ出す。ブックの中と、ブックの外のバインダの中の物を消すのは入らない。
// 中のページがどれも残っているバインダは、ページを動かして空になったので消えた物で、消したに入らない
function userOnlyRemoval(was: Library, now: Library): string | null {
  if (was.folders === now.folders && was.pages === now.pages) return null
  const stays = (id: string) => now.pages[id] !== undefined || now.folders[id] !== undefined
  const emptied = (id: string) => {
    const row = was.folders[id]
    return row?.folderRole === "binder" && row.lineup.every(r => stays(r.id))
  }
  // ゴミ箱の直下から見る（断りの文が、中の物でなく、入れた物を名指す）
  const trash = was.folders[TRASH_ID]
  for (const row of [...(trash ? [trash] : []), ...Object.values(was.folders)]) {
    const trashed = row.folderRole === "trash" || inTrash(was.folders, row.id)
    if (!trashed && !isOpenRole(row.folderRole)) continue
    for (const { id } of row.lineup) {
      if (!stays(id)) {
        if (trashed) return `${idInText(id)} is in the trash, and only the user deletes what is there`
        if (!emptied(id))
          return `${idInText(id)} would be deleted without going to the trash, which only the user does; move it to the trash instead`
      } else if (trashed && !inTrash(now.folders, id))
        return `${idInText(id)} is in the trash, and only the user takes things out of it`
    }
  }
  return null
}

// 許可スコープに backyardPage を名乗るアクション action が、引数 args で、素の書庫 library の当たるページを 1 枚に決められないときの断り
// （無ければ無い物として no-page、2 枚以上なら refused。名乗らないアクションと、1 枚に決まるときは null）
export function backyardPageMissed(action: ActionDef, args: unknown, library: Library): NoPage | RefusedWith | null {
  const found = backyardPagesNamed(action.permissionScope as AnyLibraryScope, args, library)
  if (found === undefined || found.length === 1) return null
  return found.length === 0
    ? { ok: false, reason: "no-page", detail: `${action.id}: there is no page it names with these arguments` }
    : refusedWith(
        `${action.id}: more than one page matches what it names with these arguments, so it cannot tell which`,
      )
}

// 書庫を was から next に変えるアクション action の結果の確かめ（書庫が対象のアクションと、ブックの外のバインダに行った、ブックが対象のアクションで同じ決まりを使う）。
// 認可ステップの守らせること・ブックと書庫ホームやフォルダの行の形・システムフォルダ・バックヤード（in-backyard）・利用者だけができる消し方（user-only）・ページのタイプ・名前の重なり・ブックの外の決まりとページの形のどれかを守らなければ、その断り（守れば null）
export function libraryRefusal(ctx: ActionContext, action: ActionDef, was: Library, next: Library): Refused | null {
  const broke = (what: string) => brokenResult(action.id, what)
  const kept = brokenIn(ctx, action, was, next)
  if (kept) return { ok: false, reason: "denied", ...kept }
  const before = libraryOf(was)
  const after = libraryOf(next)
  // ブックのフォルダは、どれもブックに組める（並びのエントリの中身が、書庫に在る。窓が中身を持たないブックも、ページメタで確かめる。
  // 中身を持たないブックは before にも after にも入らないので、下の確かめは、窓では中身を持つブックだけを見る。ブックの外のバインダに行うアクションは、ほかのブックを変えない）
  if (!Object.values(next.folders).every(f => f.folderRole !== "book" || bookMetaOf(next, f.id) !== undefined))
    return broke("a book (an entry of its lineup is not in the library)")
  // 変わった書庫ホーム・ゴミ箱・フォルダの行は、形に合う
  const shaped = Object.values(next.folders).every(
    f => !isOpenRole(f.folderRole) || was.folders[f.id] === f || homeOrFolderHolds(f),
  )
  if (!shaped) return broke("the shape of a folder")
  if (!systemFoldersKept(ctx.catalog, was, next))
    return refusedWith("a system folder keeps its mark, and is not removed while its plugin is on")
  const breach = backyardBreach(ctx.catalog, action, was, next)
  if (breach) return refusedInBackyard(breach)
  const removal = isUser(ctx.actor) ? null : userOnlyRemoval(was, next)
  if (removal) return refusedForUserOnly(removal)
  // 行う前から在るページとバインダのタイプも、変えない（ブックの中と外の間を動いても）
  const typesKept = keepsTypesIn(was, next)
  // 同じ入れ物の中の名前の重なりは、ブックの決まりで断る前に、名前が重なる断りにする
  const clashes = titleClashes(next, ctx.naming)
  if (clashes.length > 0) return titleTaken(next, clashes, ctx.naming)
  if (!typesKept) return refusedWith(PAGE_TYPE_KEPT)
  if (!librarySettles(ctx.catalog, before, after))
    return broke("the shape or the rules of a book, or ids repeated between books")
  if (!outsideHolds(ctx.catalog, was, next)) return broke("the rules of the pages and binders outside books")
  if (!outsidePagesSettle(ctx.catalog, was, next)) return broke("the shape or the rules of a page outside books")
  return null
}
