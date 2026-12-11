// ブックの操作（データを書き換えず、新しい値を返す）。
// 残しておいた行を読んで読めるかを決めるのは core/book-read.ts。
// ブックの並び（lineup）を読む・書くのは、ここの関数と、残しておいた行を読む core/book-read.ts と、それで並びを変える base の関数（plugins/base/utils/lineup.ts）だけ（ほかは book.lineup を直に歩かない。ページとバインダの持ち方が変わっても、呼ぶ側を変えないため）

import { type CoreCatalog, pageType } from "./core-catalog"
import { hasBinderBackground } from "./def/page-type"
import { placeOf } from "./entries"
import { isHiddenPage, isOpenRole, type Library, type PageMeta, type Pages } from "./folders"
import { type ItemPage, pageHolds } from "./placed"
import type {
  AnyPage,
  BinderEntry,
  BinderMeta,
  Book,
  BookMeta,
  LineupEntry,
  Page,
  ReferenceEntry,
  StageLineup,
} from "./schema/book"

// ブックの並び（ページタブの順。1 つはページか、1 つのタイプのページだけを入れるバインダ）
export function lineupOf(book: StageLineup): readonly LineupEntry[]
export function lineupOf(book: Pick<BookMeta, "id" | "lineup">): BookMeta["lineup"]
export function lineupOf(book: Pick<BookMeta, "id" | "lineup">): BookMeta["lineup"] {
  return book.lineup
}

// 並び entries の名前（並びの順。参照エントリは名前を持たないので入らない。隠しページは名前の重なりに数えないので入らない。名前の重なりは、これを比べる）
export const ownTitlesOf = (entries: readonly (BookMeta["lineup"][number] | Page)[]): string[] =>
  entries.flatMap(e => (e.kind === "reference" || (e.kind === "page" && isHiddenPage(e)) ? [] : [e.title]))

// 並べて見せる物: 並び lineup を持つ物 holder（ブック・バインダ、書庫のフォルダの行）から、隠しページ（ページメタの hidden）を除いた物（中のバインダからも除く。隠しページだけのバインダは、空のバインダとして残る）。
// 並びがページでなく id だけを持つ物（書庫のフォルダの行）は、ページの表 pages で隠しページかを引く。
// 並べて見せる所（ページタブ・書庫の並び・書庫の検索・最初に開くページ・隣のページ・印刷）はこれを通し、書く・確かめる所は元の並びを読む。
// 隠しページが無ければ holder のまま（同じ物には同じ値）
type Lined = { readonly kind: string; readonly id: string; readonly hidden?: true; readonly lineup?: readonly Lined[] }
const NO_PAGES: Pages = {}
// 並びの要素 e が隠しページか（並びがページでなく id だけを持つ物は、ページの表 pages で引く）
const hiddenIn = (e: Lined, pages: Pages): boolean =>
  e.kind === "page" && (isHiddenPage(e) || isHiddenPage(pages[e.id]))
const shownKept = new WeakMap<Pages, WeakMap<object, object>>()
export function lineupWithoutHiddenOf<T extends { readonly lineup: readonly object[] }>(
  holder: T,
  pages: Pages = NO_PAGES,
): T {
  const kept = shownKept.get(pages) ?? new WeakMap<object, object>()
  shownKept.set(pages, kept)
  const hit = kept.get(holder)
  if (hit) return hit as T
  const lineup = holder.lineup as readonly Lined[]
  const next = lineup.flatMap((e): Lined[] =>
    hiddenIn(e, pages) ? [] : e.kind === "binder" && e.lineup ? [lineupWithoutHiddenOf(e as Lined & T, pages)] : [e],
  )
  const same = next.length === lineup.length && next.every((e, i) => e === lineup[i])
  const shown = same ? holder : { ...holder, lineup: next }
  kept.set(holder, shown)
  return shown
}

// 並び whole を持つ物（ブック・バインダ）から lineupWithoutHiddenOf で隠しページを除いて渡し、返った並びが next の物に、隠しページを戻し入れた物（next の並びのほかは next のまま）。
// 隠しページは、元の並びで入っていた入れ物（ブックの並びか、バインダ。id で見る）に、元の並びで前に在った物のうち next のその入れ物に残る一番近い物の後ろへ戻る
// （残る物が無ければ入れ物の先頭）。入れ物が next に無ければ（消えた）、中の隠しページも戻さない。入れ物が動いていれば、一緒に付いていく。
// next がもう持つ隠しページは足さない。next が渡した物（lineupWithoutHiddenOf(whole)）のままなら whole、並びだけがそのままなら並びを whole の並びにした物を返す。隠しページが無ければ next のまま
export function withHiddenPagesBack<T extends { readonly lineup: readonly object[] }>(whole: T, next: T): T {
  const shown = lineupWithoutHiddenOf(whole)
  if (next === shown) return whole
  if (next.lineup === shown.lineup) return { ...next, lineup: whole.lineup }
  const holders = new Map<string, readonly Lined[]>([[TOP, whole.lineup as readonly Lined[]]])
  for (const e of whole.lineup as readonly Lined[]) if (e.kind === "binder" && e.lineup) holders.set(e.id, e.lineup)
  const kept = new Set<string>()
  const walk = (lineup: readonly Lined[]) => {
    for (const e of lineup) {
      kept.add(e.id)
      if (e.kind === "binder" && e.lineup) walk(e.lineup)
    }
  }
  walk(next.lineup as readonly Lined[])
  const back = (holder: string, lineup: readonly Lined[]): readonly Lined[] => {
    const was = holders.get(holder)
    return was ? hiddenPutBack(was, lineup, e => hiddenIn(e, NO_PAGES), kept) : lineup
  }
  const top = back(TOP, next.lineup as readonly Lined[]).map(e => {
    if (e.kind !== "binder" || !e.lineup) return e
    const lineup = back(e.id, e.lineup)
    return lineup === e.lineup ? e : { ...e, lineup }
  })
  const same = top.length === next.lineup.length && top.every((e, i) => e === next.lineup[i])
  return same ? next : { ...next, lineup: top }
}
// withHiddenPagesBack の、並びそのもの（ブックの並び）を指す入れ物の id（エントリの id と重ならない）
const TOP = ""

// 入れ物の元の並び was から隠した物（hidden が当たる物）を除いて渡し、返った並びが lineup のとき、隠した物を lineup に戻し入れた並び:
// 隠した物は、元の並びで前に在った物のうち lineup に残る一番近い物の後ろへ戻る（残る物が無ければ先頭）。kept の id の物（lineup のどこかがもう持つ物）は戻さない。
// 戻す物が無ければ lineup のまま（withHiddenPagesBack と、書庫が対象のアクションの withHiddenRowsBack が使う）
export function hiddenPutBack<E extends { readonly id: string }>(
  was: readonly E[],
  lineup: readonly E[],
  hidden: (e: E) => boolean,
  kept: ReadonlySet<string>,
): readonly E[] {
  if (!was.some(e => hidden(e) && !kept.has(e.id))) return lineup
  const here = new Set(lineup.map(e => e.id))
  const after = new Map<string, E[]>()
  let anchor = TOP
  for (const e of was) {
    if (hidden(e)) {
      if (!kept.has(e.id)) after.set(anchor, [...(after.get(anchor) ?? []), e])
    } else if (here.has(e.id)) anchor = e.id
  }
  return [...(after.get(TOP) ?? []), ...lineup.flatMap(e => [e, ...(after.get(e.id) ?? [])])]
}

// このブックが持つページを、並びの順に（バインダの中のページも、バインダの所に続けて）
export function pagesOf(book: StageLineup): readonly ItemPage[]
export function pagesOf(book: BookMeta): readonly PageMeta[]
export function pagesOf(book: StageLineup | BookMeta): readonly PageMeta[] {
  return (book.lineup as BookMeta["lineup"]).flatMap((e): readonly PageMeta[] =>
    e.kind === "page" ? [e] : e.kind === "binder" ? e.lineup : [],
  )
}

// ブックのバインダを、並びの順に
export const bindersOf = (book: StageLineup): readonly BinderEntry[] =>
  book.lineup.flatMap(e => (e.kind === "binder" ? [e] : []))

// バインダが無いときの値（ページがバインダに入っていない findPage の binder・binderOf。id のバインダが無い findBinder）
export const NO_BINDER = "none"

// ページが無いときの値（開いているページが無い・ページを開いていない・id のページが無い）
export const NO_PAGE = "none"

// 開いている物がブックでないとき（何も開いていないか、ブックの外のページ）の、ブックの値（コマンドの文脈の book・道具を問う所の book）
export const NO_BOOK = "none"

// id のページと、それが入っているバインダ（並びに直に入っているページは binder が NO_BINDER。無ければ NO_PAGE）
export function findPage(
  book: StageLineup,
  id: string,
): { page: ItemPage; binder: BinderEntry | typeof NO_BINDER } | typeof NO_PAGE
export function findPage(
  book: BookMeta,
  id: string,
): { page: PageMeta; binder: BinderMeta | typeof NO_BINDER } | typeof NO_PAGE
export function findPage(
  book: StageLineup | BookMeta,
  id: string,
): { page: PageMeta; binder: object | typeof NO_BINDER } | typeof NO_PAGE {
  for (const e of book.lineup as BookMeta["lineup"]) {
    if (e.kind === "page") {
      if (e.id === id) return { page: e, binder: NO_BINDER }
    } else if (e.kind === "binder") {
      const found = e.lineup.find(p => p.id === id)
      if (found) return { page: found, binder: e }
    }
  }
  return NO_PAGE
}

// ページが対象のアクションの宛先のページ id: 並びのページ（findPage）か、バインダのバインダ背景のページ（開く・出す・指す所は findPage で引き、バインダ背景のページを引かない）
export function findActionPage(
  book: StageLineup,
  id: string,
): { page: ItemPage; binder: BinderEntry | typeof NO_BINDER } | typeof NO_PAGE {
  const found = findPage(book, id)
  if (found !== NO_PAGE) return found
  const binder = bindersOf(book).find(b => b.background?.id === id)
  const page = binder ? binderBackgroundOf(binder) : NO_PAGE
  return binder && page !== NO_PAGE ? { page, binder } : NO_PAGE
}

// バインダ binder のバインダ背景のページ（持たなければ NO_PAGE。中身の無いバインダ〈ブックメタの並びの物〉なら、ページメタ）
export function binderBackgroundOf(binder: BinderEntry): ItemPage | typeof NO_PAGE
export function binderBackgroundOf(binder: BinderMeta): Page | typeof NO_PAGE
export function binderBackgroundOf(binder: BinderEntry | BinderMeta): object | typeof NO_PAGE {
  return binder.background ?? NO_PAGE
}

// findPage が見つけたページ（NO_PAGE なら undefined）。core とホストのエンジンの中の、無いを undefined で受ける関数に渡すときに使う（プラグイン API には出さない。プラグインは NO_PAGE と比べる）
export const foundPage = (found: ReturnType<typeof findPage>): ItemPage | undefined =>
  found === NO_PAGE ? undefined : found.page

// バインダ binder の中のページを、並びの順に（バインダが無ければ空）
export function pagesIn(book: StageLineup, binder: string): readonly ItemPage[]
export function pagesIn(book: Pick<BookMeta, "id" | "lineup">, binder: string): readonly Page[]
export function pagesIn(book: Pick<BookMeta, "id" | "lineup">, binder: string): readonly Page[] {
  const found = findBinder(book as BookMeta, binder)
  return found === NO_BINDER ? [] : found.lineup
}

// id のバインダ（無ければ NO_BINDER）
export function findBinder(book: StageLineup, id: string): BinderEntry | typeof NO_BINDER
export function findBinder(book: Pick<BookMeta, "lineup">, id: string): BinderMeta | typeof NO_BINDER
export function findBinder(book: StageLineup | Pick<BookMeta, "lineup">, id: string): object | typeof NO_BINDER {
  return (book.lineup as BookMeta["lineup"]).find(e => e.kind === "binder" && e.id === id) ?? NO_BINDER
}

// 並びのページを 1 枚ずつ f で替える（バインダの中も。f が undefined を返したページは除く）
export function mapPages<B extends StageLineup>(book: B, f: (page: AnyPage) => AnyPage | undefined): B {
  const lineup = book.lineup.flatMap((e): LineupEntry[] => {
    if (e.kind === "page") return [f(e)].flatMap(x => x ?? [])
    if (e.kind === "reference") return [e]
    const inner = e.lineup.flatMap((p): AnyPage[] => [f(p)].flatMap(x => x ?? []))
    if (!e.background) return [{ ...e, lineup: inner }]
    const { background: was, ...rest } = e
    const background = f(was)
    return [{ ...rest, lineup: inner, ...(background ? { background } : {}) }]
  })
  return { ...book, lineup }
}

// ページをエントリにする。page に置いたアイテムがページのタイプの選んだものかは型では確かめられないので、ページの型だと言い張る
// （形は perform がアクションの後に機能台帳のブックの形で確かめ直す）
const entryOf = (page: ItemPage): AnyPage => page as AnyPage

// ブック book の、同じ id のページを page に替える（場所は変えない。無ければ何も変えない）
export function putPage<B extends StageLineup>(book: B, page: ItemPage): B {
  return mapPages(book, e => (e.id === page.id ? entryOf(page) : e))
}

// id の参照エントリ（無ければ undefined）
export const findReference = (book: StageLineup | BookMeta, id: string): ReferenceEntry | undefined =>
  referencesOf(book).find(r => r.id === id)

// ブックのバインダ背景のページを、バインダの並びの順に（pagesOf には入らない）
function binderBackgroundsOf(book: StageLineup): readonly ItemPage[]
function binderBackgroundsOf(book: BookMeta): readonly PageMeta[]
function binderBackgroundsOf(book: StageLineup | BookMeta): readonly PageMeta[] {
  return (book.lineup as BookMeta["lineup"]).flatMap((e): readonly PageMeta[] =>
    e.kind === "binder" && e.background ? [e.background] : [],
  )
}

// ブックが持つ全部のページ: 並びのページ（pagesOf）と、バインダ背景のページ（並びの外）。確かめ・変わりを見る所はこれで回り、開く・出す・指す所は pagesOf で回る
export function allPagesOf(book: StageLineup): readonly ItemPage[]
export function allPagesOf(book: BookMeta): readonly PageMeta[]
export function allPagesOf(book: StageLineup | BookMeta): readonly PageMeta[] {
  return [...pagesOf(book as BookMeta), ...binderBackgroundsOf(book as BookMeta)]
}

// ブックの中の id（ページ・バインダ背景のページ・バインダ・参照エントリ）。ブックの中で重ならない
export const lineupIds = (book: StageLineup): string[] => [
  ...pagesOf(book).map(p => p.id),
  ...binderBackgroundsOf(book).map(p => p.id),
  ...bindersOf(book).map(f => f.id),
  ...referencesOf(book).map(r => r.id),
]

// ブックの参照エントリを、並びの順に
export const referencesOf = (book: StageLineup | BookMeta): readonly ReferenceEntry[] =>
  (book.lineup as BookMeta["lineup"]).flatMap(e => (e.kind === "reference" ? [e] : []))

// 設定の項目を消す（既定に戻す）印: withSettings の patch の、項目の値に置く
export const RESET_SETTING: unique symbol = Symbol("reset setting")

// ブックかページの設定の項目（settings のフィールド）を変えた値: patch（項目の id → 値）の RESET_SETTING の項目は消し、undefined の項目は変えない。
// 項目が 1 つも無くなれば settings のフィールドも消す
export function withSettings<T extends object>(target: T, patch: Readonly<Record<string, unknown>>): T {
  const settings: Record<string, unknown> = { ...(target as { settings?: Record<string, unknown> }).settings }
  for (const [k, v] of Object.entries(patch)) {
    if (v === RESET_SETTING) delete settings[k]
    else if (v !== undefined) settings[k] = v
  }
  const { settings: _old, ...rest } = target as T & { settings?: unknown }
  return (Object.keys(settings).length > 0 ? { ...rest, settings } : rest) as T
}

// ブックが、データの形の外の決まりを守っているか:
// - ページとバインダの id は、ブックの中で重ならない
// - まとまるタイプ（grouping が binder）のページは、そのタイプのバインダの中にだけある。バインダが入れるタイプは、まとまるタイプ
// - 同じブックかバインダの中（ブックの並び・バインダの中）で、名前（ページとバインダの title）は重ならない
// - バインダの中のページは、紙と向きが同じ
// - どのページも、タイプの決まり（holds）と、つなぐものの定義の決まりを守る
export function holds(catalog: CoreCatalog, book: Book): boolean {
  if (!lineupHolds(catalog, book) || !titlesHold(book)) return false
  return allPagesOf(book).every(p => (pageType(catalog, p.type).holds?.(p, catalog) ?? true) && pageHolds(catalog, p))
}

// ブックの並びの決まり（ページ 1 枚の中身に依らない決まり。破ればブックごと読めない）を守っているか: id が重ならない・参照エントリの決まり・
// 並びに直に入るページはバインダの外に置けるタイプ・バインダは名前に依らないバインダの決まりを守る。読めないページは id だけを見る
// （タイプが分からないので、並びに直に入るタイプか・バインダのタイプと同じか・紙と向きがそろうかは見ない。タイプが機能台帳に無いバインダは、中が読めないページだけで、空でなければ守っている）。
// 名前の重なりは見ない（読んだときは書庫を整える所が番号で直し、アクションでは holds が断る）
export function lineupHolds(catalog: CoreCatalog, book: Book): boolean {
  const ids = lineupIds(book)
  if (new Set(ids).size !== ids.length) return false
  if (!referencesHold(book)) return false
  for (const e of book.lineup) {
    if (e.kind === "page") {
      if (!pageHoldsOutsideBinder(catalog, e)) return false
    } else if (e.kind === "binder" && !binderHolds(catalog, e)) return false
  }
  return true
}

// ブックの並びとその中のバインダで、名前が重ならないか
export function titlesHold(book: Book): boolean {
  return distinctTitles(ownTitlesOf(book.lineup)) && bindersOf(book).every(b => distinctTitles(ownTitlesOf(b.lineup)))
}

// 並びの参照エントリの決まり: 指す先が、同じブックの中の物でなく、同じ先を指す参照エントリが 2 つ無い
// （指す先が書庫に在るかは、ブック 1 冊では分からないので見ない。在るかで残すか消すかは、書庫を読む所が決める）
function referencesHold(book: Book): boolean {
  const own = new Set(lineupIds(book))
  const targets = book.lineup.flatMap(e => (e.kind === "reference" ? [e.of.id] : []))
  return new Set(targets).size === targets.length && targets.every(t => !own.has(t))
}

// 名前の重なりの無い並びか（名前の無い物は数えない）
function distinctTitles(names: readonly string[]): boolean {
  const titles = names.filter(t => t !== "")
  return new Set(titles).size === titles.length
}

// バインダの入れるタイプと、中のページのページメタ（名前に依らない決まりは、これだけで決まる）
export type MetaBinder = { pageType: string; lineup: readonly PageMeta[]; background?: PageMeta }

// バインダの決まり（ブックの中でも外でも同じ）を守っているか: 入れるタイプは、まとまるタイプ／中のページは、入れるタイプのページ／中のページは、紙と向きが同じ／
// バインダ背景を持つタイプのバインダだけが、バインダ背景のページ（入れるタイプのページ。設定の項目の値を持たない）を持つ。
// 名前の重なりは見ない（lineupHolds と同じ。名前に依らないので、ページメタだけで決まる）
export function binderHolds(catalog: CoreCatalog, binder: MetaBinder): boolean {
  if (binder.lineup.some(p => p.type !== binder.pageType)) return false
  const type = catalog.pageTypes.get(binder.pageType)
  if (type?.grouping !== "binder") return false
  // バインダ背景のページは、持つタイプだけが持ち、同じタイプで設定の項目を持たない（無いのは許す。行った後に core が足す: binder-background.ts）。
  // 紙と向きは並びにそろえて core が直すので、ここでは比べない
  const background = binder.background
  if (background && (!hasBinderBackground(type) || background.type !== binder.pageType || "settings" in background))
    return false
  return sharesPaper(binder)
}

// バインダに入らずに（ブックの並びに直に・ブックの外に）置けるページか: まとまるタイプ（grouping が binder）でない
export const pageHoldsOutsideBinder = (catalog: CoreCatalog, page: Pick<PageMeta, "type">): boolean =>
  catalog.pageTypes.get(page.type)?.grouping !== "binder"

// ブックの外のバインダの決まりを守っているか: バインダの決まり（binderHolds）を守り、空でない
export const binderHoldsOutside = (catalog: CoreCatalog, binder: BinderEntry): boolean =>
  binder.lineup.length > 0 && binderHolds(catalog, binder)

// 書庫 next のうち、書庫 was から変わったフォルダとページの行に関わる所が、ブックの外（書庫ホーム・ゴミ箱・フォルダの直下。ゴミ箱の中も）の決まりを守っているか:
// 直下のページは pageHoldsOutsideBinder を、直下のバインダは binderHoldsOutside を守り、バインダの設定の項目の値は機能台帳の形に合う（読む側の readLibrary・unreadableUnitsOf と同じ決まり）
export function outsideHolds(catalog: CoreCatalog, was: Library, next: Library): boolean {
  const { pages, folders } = next
  const outside = (id: string) => isOpenRole(folders[id]?.folderRole)
  const looseOk = (id: string): boolean => {
    const page = pages[id]
    return page === undefined || pageHoldsOutsideBinder(catalog, page)
  }
  const binderOk = (id: string): boolean => {
    const row = folders[id]
    if (row?.folderRole !== "binder") return true
    const lineup = row.lineup.map(r => pages[r.id])
    if (lineup.some(p => p === undefined)) return false
    const { title, pageType } = row
    if (row.settings !== undefined && !catalog.outermostSettingsSchema.safeParse(row.settings).success) return false
    return binderHoldsOutside(catalog, { kind: "binder", id, title, pageType, lineup: lineup as AnyPage[] })
  }
  for (const f of Object.values(folders)) {
    if (was.folders[f.id] === f) continue
    if (f.folderRole === "binder") {
      const holder = placeOf(folders, f.id)?.holder.id
      if (holder !== undefined && outside(holder) && !binderOk(f.id)) return false
      continue
    }
    if (!outside(f.id)) continue
    for (const r of f.lineup) {
      if (r.kind === "page" && !looseOk(r.id)) return false
      if (r.kind === "binder" && !binderOk(r.id)) return false
    }
  }
  for (const [id, page] of Object.entries(pages)) {
    if (was.pages[id] === page) continue
    const holder = placeOf(folders, id)?.holder
    if (holder?.folderRole === "binder") {
      const over = placeOf(folders, holder.id)?.holder.id
      if (over !== undefined && outside(over) && !binderOk(holder.id)) return false
    } else if (holder !== undefined && outside(holder.id) && !looseOk(id)) return false
  }
  return true
}

// バインダの中のページが、紙と向きをそろえているか
function sharesPaper(binder: Pick<MetaBinder, "lineup">): boolean {
  const pages = binder.lineup
  const lead = pages[0]
  return pages.every(p => p.paper === lead?.paper && p.orientation === lead.orientation)
}

// ブックを変えた前と後で、同じ id のページのタイプと、同じ id のバインダが入れるタイプが同じか（どちらも、作ったあと変えない）
export function keepsPageTypes(before: Book, after: Book): boolean {
  const typed = (book: Book) => [
    ...allPagesOf(book).map(p => [p.id, p.type] as const),
    ...bindersOf(book).map(f => [f.id, f.pageType] as const),
  ]
  const was = new Map(typed(before))
  return typed(after).every(([id, type]) => !was.has(id) || was.get(id) === type)
}

// 書庫を was から next に変えた前と後で、同じ id のページのタイプと、同じ id のバインダが入れるタイプが同じか
// （ブックの中・外・ゴミ箱のどこに在っても、その間を動いても）
export function keepsTypesIn(was: Library, next: Library): boolean {
  const pagesKept = Object.entries(next.pages).every(([id, page]) => {
    const before = was.pages[id]
    return before === undefined || before.type === page.type
  })
  return (
    pagesKept &&
    Object.values(next.folders).every(f => {
      const before = was.folders[f.id]
      return f.folderRole !== "binder" || before?.folderRole !== "binder" || before.pageType === f.pageType
    })
  )
}

// ページの id から、そのページと、今それを持っているブック（ページの id はブックをまたいでも重ならない。同じ id のページが 2 冊にあれば、どちらとも決めずに無いとする）
export function pageById(
  books: Readonly<Record<string, Book>>,
  id: string,
): { book: Book; page: ItemPage; binder: BinderEntry | typeof NO_BINDER } | undefined {
  let found: { book: Book; page: ItemPage; binder: BinderEntry | typeof NO_BINDER } | undefined
  for (const book of Object.values(books)) {
    const at = findPage(book, id)
    if (at === NO_PAGE) continue
    if (found) return undefined
    found = { book, ...at }
  }
  return found
}
