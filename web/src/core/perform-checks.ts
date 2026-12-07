// アクションの結果が形と決まりに合うかを確かめ、認可ステップに渡す変わりを組む（ページ・ブック・書庫・レコード。整えと認可ステップの守らせること（keeps）は core/mediator）

import { holds } from "./book"
import { distinctBooks, pageSettles } from "./book-read"
import { pageChangeOf } from "./changes"
import type { CoreCatalog } from "./core-catalog"
import type { ActionDef } from "./def/action"
import type { BackyardEntries, PlaceChange } from "./def/permission"
import { type AnyLibraryScope, libraryScopeOf } from "./def/permission-scope"
import { backyardEntryOf, binnedBetween } from "./entries"
import { type Folders, isHiddenPage, type Library, type PageMeta } from "./folders"
import { bookIdOf, foldersOver, isAbsent, permissionFoldersOf } from "./folders-tree"
import type { Books } from "./library"
import type { PageCheck } from "./mediator"
import type { ItemPage } from "./placed"
import { NO_RECORD, REMOVED } from "./records"
import type { Book } from "./schema/book"
import { settledAfter } from "./settle"

// アクションが返したブックが、機能台帳のブックの形に合い、データの形の外の決まりも守っているか（型を言い張った所があっても、ここで止める）
export function settles(catalog: CoreCatalog, book: Book): boolean {
  return catalog.bookSchema.safeParse(book).success && holds(catalog, book)
}

// 書庫が対象のアクションの結果で、変わったブックが（置いた鍵がブックの id で）形に合っていて、ブックどうしで id（ブック・ページ・バインダ）が重ならないか
// （ページもフォルダも、ちょうど 1 つのフォルダに入る。作ったブックのページの id が、ほかのブックのページの id と重なれば断る）
export function librarySettles(catalog: CoreCatalog, before: Books, after: Books): boolean {
  return (
    Object.entries(after).every(([key, b]) => b.id === key) &&
    distinctBooks(Object.values(after)).warnings.length === 0 &&
    settledAfter(Object.values(before), Object.values(after), b => settles(catalog, b))
  )
}

// 前のフォルダ was のブック from と、後のフォルダ now のブック to の、バックヤードの印と workKey（ブックが無い側は無い）
export function backyardEntriesBetween(
  was: Folders,
  from: string | undefined,
  now: Folders,
  to: string | undefined,
): BackyardEntries {
  const before = from === undefined ? undefined : backyardEntryOf(was, from)
  const after = to === undefined ? undefined : backyardEntryOf(now, to)
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) }
}

// 書庫 library の中のページ id の居場所: ブックの中か、ブックの外か（表に無ければ undefined）
const pagePlaceIn = (library: Library, id: string): "book" | "outside" | undefined =>
  !(id in library.pages) ? undefined : bookIdOf(library.folders, id) === undefined ? "outside" : "book"

// 書庫が was から next に変わる間に、変わった・足したブックの外のページ（ゴミ箱の中も）が、どれもページの形と決まりに合うか。
// ステージエントリが持つ設定の項目の値を受けるのは、ブックの外のページ 1 枚だけ（ブックの外のバインダの中のページが持てば、形に合わない）
// （ブックの中のページは、ブックの確かめ librarySettles が見る。タイプを変えていないかは、置き場所に依らず keepsTypesIn が見る）
export function outsidePagesSettle(catalog: CoreCatalog, was: Library, next: Library): boolean {
  return Object.entries(next.pages).every(([id, page]) => {
    const before = was.pages[id]
    if (before === page || pagePlaceIn(next, id) !== "outside") return true
    const asOutermost = permissionFoldersOf(next.folders, id).length === 0
    return pageSettles(catalog, page, asOutermost)
  })
}

// ページの表を was から next に変えたとき、隠しページかが変わったページ（隠しページにした・戻した物と、隠しページとして足した物。ブックの中でも外でも）の、行った後のページメタ。
// restores なら、足した物は入れない（消した物を在るように戻す置き直しは、隠しページを隠しページのまま戻す）
const hidingChangedIn = (
  was: Readonly<Record<string, PageMeta>>,
  next: Readonly<Record<string, PageMeta>>,
  restores: boolean,
): PageMeta[] =>
  Object.entries(next).flatMap(([id, page]) =>
    page !== was[id] && isHiddenPage(page) !== isHiddenPage(was[id]) && !(restores && was[id] === undefined)
      ? [page]
      : [],
  )

// 隠しページの決まりの断りの文（AI への説明）: 名乗らないアクションが隠しページかを変えた・名乗ったアクションが名指していないページの隠しページかを変えた・
// hideable を名乗っていないタイプのページを隠しページにした
const HIDING_UNCLAIMED =
  'only an action whose permission scope names its entries with where "hide" can hide a page or show it again'
const HIDING_UNNAMED = 'an action can hide or show again only the pages it names with where "hide"'
const UNHIDEABLE = "a page can be hidden only when its page type says it can (hideable)"

// アクション action が、引数 args で、隠しページにする・戻すと名乗るエントリ（書庫の許可スコープの where が "hide" のエントリ）の id。名乗らなければ空
export function hidingNamed(action: ActionDef, args: unknown): ReadonlySet<string> {
  if (action.target !== "library") return NO_NAMED
  const entries = libraryScopeOf(action.permissionScope as AnyLibraryScope, args)?.entries ?? []
  const named = entries.flatMap(e => (e.where === "hide" ? [e.entry] : []))
  return named.length === 0 ? NO_NAMED : new Set(named)
}
const NO_NAMED: ReadonlySet<string> = new Set()

// ページの表を was から next に変えたときの、隠しページの決まりの断りの文（決まりを守れば undefined）:
// 隠しページかを変えてよいのは、書庫のエントリの許可スコープに where "hide" を名乗るアクションが名指したページ（named）だけで、隠しページにできるのは、タイプが hideable を名乗ったページだけ。
// 名指すのはページそのもの（ブック・バインダを名指しても、中のページの隠しページかは変えられない）。restores は、アクションが画面の履歴の置き直し（ActionDef の restores）か
export function hidingDeclined(
  catalog: CoreCatalog,
  was: Readonly<Record<string, PageMeta>>,
  next: Readonly<Record<string, PageMeta>>,
  named: ReadonlySet<string>,
  restores = false,
): string | undefined {
  const changed = hidingChangedIn(was, next, restores)
  if (changed.length === 0) return undefined
  if (named.size === 0) return HIDING_UNCLAIMED
  if (changed.some(p => !named.has(p.id))) return HIDING_UNNAMED
  return changed.some(p => isHiddenPage(p) && catalog.pageTypes.get(p.type)?.hideable !== true) ? UNHIDEABLE : undefined
}

// 書庫 library のページ id の、認可ステップに見せる値（無い物として扱うページ〈isAbsent〉は無い物）
function checkedPage(library: Library, id: string): ItemPage | undefined {
  const row = library.pages[id]
  return row && !isAbsent(library, id) ? row : undefined
}

// 書庫が was から now に変わる間の、ブックの外で変わったページと、ブックとの間を出入りしたページの確かめ（ブックの中だけに在ったページは入れない）。
// 値も置き場所も変わらないページは入れない
export function pageChecksBetween(was: Library, now: Library): PageCheck[] {
  const binned = binnedBetween(was, now)
  const ids = new Set([...Object.keys(was.pages), ...Object.keys(now.pages)])
  return [...ids].flatMap(id => {
    const from = pagePlaceIn(was, id)
    const to = pagePlaceIn(now, id)
    if (from !== "outside" && to !== "outside") return []
    const before = checkedPage(was, id)
    const after = checkedPage(now, id)
    const place = from && to ? placeChangeOf(was, now, id, binned) : "same"
    if ((!before && !after) || (before === after && place === "same")) return []
    return [
      {
        before,
        after,
        folders: {
          before: from ? permissionFoldersOf(was.folders, id) : [],
          after: to ? permissionFoldersOf(now.folders, id) : [],
        },
        change: pageChangeOf(id, before, after),
        place,
        backyardEntry: backyardEntriesBetween(
          was.folders,
          bookIdOf(was.folders, id),
          now.folders,
          bookIdOf(now.folders, id),
        ),
      },
    ]
  })
}

// 書庫が was から now に変わる間の、エントリ id の置き場所の変化
export function placeChangeOf(
  was: Library,
  now: Library,
  id: string,
  binned: ReturnType<typeof binnedBetween>,
): PlaceChange {
  if (binned.trashed.includes(id)) return "trashed"
  if (binned.restored.includes(id)) return "restored"
  const before = foldersOver(was.folders, id)
  const after = foldersOver(now.folders, id)
  return before.length === after.length && before.every((f, i) => f.id === after[i]?.id) ? "same" : "moved"
}

// アクションの対象が、対象の定義が足した種類か
export const isRecordTarget = (catalog: CoreCatalog, target: string): boolean => catalog.subjects.has(target)

// レコードが対象のアクションの結果 next が形を守っているか: 新しいレコードは種類の形に合い、id は変わらず（作るときは新しい id）、消すなら now がある。
// 種類が形のほかの確かめ（対象の定義の check）を書いていれば、それにも通る（郵便なら、郵便の種類が機能台帳にあって、その形にも合う）
export function recordSettles(catalog: CoreCatalog, target: string, now: unknown, next: unknown): boolean {
  if (next === REMOVED) return now !== NO_RECORD
  const def = catalog.subjects.get(target)
  const fits = def?.record.safeParse(next)
  if (!fits?.success) return false
  if (def?.check && def.check(next, catalog).length > 0) return false
  return now === NO_RECORD || (now as { id: string }).id === (next as { id: string }).id
}
