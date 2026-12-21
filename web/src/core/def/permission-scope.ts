// 許可スコープ: アクションが変える所（Where）の宣言の形と、宣言と引数から所を出す関数。認可ステップとページのタイプは、行う前にこの所で問う
import { z } from "zod"
import type { CoreCatalog } from "../core-catalog"
import { backyardBookOf, pagesWantedIn } from "../entries"
import type { Library } from "../folders"
import { idRef } from "../id-ref"
import type { BookMeta } from "../schema/book"

// 変える所。中身を変える所: page はページの id、ids はそのページの中の id を持つ物（アイテム・形の中身・ページのフィールドの中の物）の id、allPages はどのページも変える。
// 並びを変える所（ページの中身は変えない）: entries は動かす・複製する・消す・名前を変えるエントリ（ページかバインダ）の id、creates は作るページのタイプの id（まだ分からなければ ANY_PAGE_TYPE）。
// どれも無ければ、ブック自身（名前・ブックが持つ設定など）
export interface Where {
  page?: string
  ids?: readonly string[]
  allPages?: true
  entries?: readonly string[]
  creates?: string
  place?: true // 書庫の中の、ブックの置き場所だけ（書庫が対象のアクションが、ブックを動かすだけで、ブックの中は何も変えない）
  // entries を、エントリとして変える印（書庫が対象のアクションが添える）: 置き場所だけ（place。ブックの中で並べ替える・ブックの間を動かす。ページの中身は変えない）か、
  // 名前だけ（title）か、ロックだけ（lock）か、隠しページにする・戻すだけ（hide）。無ければ、エントリをほかの変え方（写す・中身ごと）で扱う
  entriesChange?: "place" | "title" | "lock" | "hide"
}

// 引数の形 A のうち、値の型が V に当たる引数の名前
export type ArgsOfType<A, V> = { [K in keyof A & string]-?: NonNullable<A[K]> extends V ? K : never }[keyof A & string]

// 許可スコープ: ブックが対象のアクションが、どこを変えるかの宣言。認可ステップは、行う前にこの所で問い、使えるかを決めるページのタイプも、この所から決まる
// （ページならそのページのタイプ、エントリならそのページのタイプかバインダに入るページのタイプ、作るページならそのタイプ）。
// "book" はブック自身だけを変える（ページもアイテムも並びも変えない。ページのタイプでは決まらない）。
// page には、ページの id が入っている引数の名前を書く（そのページを丸ごと変える・消す。ページの中身を変えるアクションは、ページを対象にして PagePermissionScope で書く）。
// entry には、エントリ（ページかバインダ）の id が入っている引数の名前を書く（中身を変えずに、動かす・複製する・消す・名前を変える）。
// creates には、作るページのタイプの id が入っている引数の名前を書く。引数の名前で言えなければ、引数と宛先の並び（ブックか、ブックの外のバインダ 1 つだけの並び）から所を返す関数を書く。
// pages と denied: "skip" は、いくつものページをまとめて変えるアクションが書く: pages にはページの id の並びか "all"（ブックの全部のページ）が入っている引数の名前を書く。
// 認可ステップとページのタイプには 1 枚ごとに問い、止められたページは変えずに飛ばす（止められなかったページの id を、run の ctx.permittedPages で受ける）。全部止められたら断る
export type PermissionScope<A = unknown> =
  | "book"
  | { pages: ArgsOfType<A, "all" | readonly string[]>; denied: "skip" }
  | { page: ArgsOfType<A, string> }
  | { entry: ArgsOfType<A, string> }
  | { creates: ArgsOfType<A, string> }
  | ((args: A, book: ScopedLineup) => Where)

// ページが対象のアクションの許可スコープ: そのページのどこを変えるかの宣言（ページは宛先で決まる）。
// "page" はページ全体（ページのフィールドや、どの物でも）。item・items には、アイテムの id・アイテムの id の並びが入っている引数の名前を書く。
// 引数の名前で言えなければ、引数から変える物の id の並びを返す関数を書く
export type PagePermissionScope<A = unknown> =
  | "page"
  | { item: ArgsOfType<A, string> }
  | { items: ArgsOfType<A, readonly string[]> }
  | ((args: A) => readonly string[])

// 表に並べたアクションの、ページが対象の許可スコープ（引数の形を問わない形）
export type AnyPagePermissionScope =
  | "page"
  | { item: string }
  | { items: string }
  | ((args: never) => readonly string[])

// ページが対象の許可スコープから、宛先のページ page と引数 args での所を出す
export function pageScopeOf(scope: AnyPagePermissionScope | undefined, page: string, args: unknown): Where {
  if (scope === undefined || scope === "page") return { page }
  if (typeof scope === "function") return { page, ids: (scope as (args: unknown) => readonly string[])(args) }
  const a = args as Record<string, unknown>
  if ("item" in scope) {
    const item = a[scope.item]
    return typeof item === "string" ? { page, ids: [item] } : { page }
  }
  const items = a[scope.items]
  return Array.isArray(items) ? { page, ids: items.filter((id): id is string => typeof id === "string") } : { page }
}

// 表に並べたアクションの許可スコープ（引数の形を問わない形。書くときの型は PermissionScope<A>）
export type AnyPermissionScope =
  | "book"
  | { pages: string; denied: "skip" }
  | { page: string }
  | { entry: string }
  | { creates: string }
  | ((args: never, book: ScopedLineup) => Where)

// 利用者の設定が対象のアクションの許可スコープ: どの項目を変えるかの宣言。使えるかは、行う前に項目ごとに問う（core/inspect.ts）。
// settings には、変える項目の id を鍵に持つ引数の名前を書く。引数の名前で言えなければ、引数から変える項目の id を返す関数を書く
export type SettingsScope<A = unknown> =
  | { settings: ArgsOfType<A, Readonly<Record<string, unknown>>> }
  | ((args: A) => readonly string[])

// 表に並べたアクションの、利用者の設定の許可スコープ（引数の形を問わない形）
export type AnySettingsScope = { settings: string } | ((args: never) => readonly string[])

// 書庫が対象のアクションの許可スコープ: どのブックを変えるかの宣言。認可ステップは、行う前に変えるブックごとに問う。
// book・books には、ブックの id・ブックの id の並びが入っている引数の名前を書き、where に "all-pages" を書けば、そのブックのページを含む全部を変える。
// ブックを作るアクションは "create" と書く（認可ステップは、空のブックで問う）。
// entry・entries には、エントリ（ブック・フォルダ・ページ・バインダ）の id・id の並びが入っている引数の名前を書き、where に、そのエントリをどう変えるかを書く:
// "all-pages" は中身ごと（ゴミ箱に入れる・消す）、"place" は置き場所だけ、"title" は名前だけ、"copy" は複製して隣か into の先に足す、"lock" はロックだけを掛け外しする、"hide" は隠しページにする・戻すだけ（ページメタの hidden を変えてよいのは、これを名乗るアクションだけ）。どこに、どの所で問うかは、core がエントリから出す
// （ブックならそのブックに、中身ごとなら全部のページ・置き場所だけなら置き場所・名前だけとロックだけならブック自身の所で。フォルダなら中のブックの全部と、中のブックの外のページの全部に同じく
// （名前だけ・複製だけ・ロックだけなら、どれにも問わない）。ブックの中のページ・バインダなら、そのブックのそのエントリに、動かす・名前を変える・ロックを掛け外しするなら印 entriesChange を添えて。
// ブックの外のページならそのページに、ブックの外のバインダなら中のページの全部に（名前だけ・複製だけ・設定の項目の値だけ・ロックだけなら問わない）、ページへの問いとして、エントリの変え方を where の entry に添えて）。
// entry の動かす先か写す先のフォルダの id が入っている引数の名前を into に書けば、先がほかのブックかその中のとき、そのブックにも入るエントリとして問う。
// 隠しページにする・戻すアクション（where "hide"）は、entry の代わりに backyardPage に、バックヤードのブックの中のページを名乗れる（BackyardPageScope。core が素の書庫で解いて、解いたページを entry として扱う）。
// 引数の名前で言えなければ、引数から変えるブックを返す関数を書く（機能台帳も受ける。作例の id から作るページのタイプを引くときなど）。行う前に変えるブックが分からなければ "unknown"（行った後の確かめだけで止める）
export type LibraryScope<A = unknown> =
  | "unknown"
  | { book: ArgsOfType<A, string>; where?: "all-pages" }
  | { books: ArgsOfType<A, readonly string[]>; where?: "all-pages" }
  | { entry: ArgsOfType<A, string>; where: EntryWhere; into?: ArgsOfType<A, string> }
  | { entries: ArgsOfType<A, readonly string[]>; where: EntryWhere }
  | { backyardPage: BackyardPageScope<A>; where: "hide" }
  | "create"
  | ((args: A, catalog: CoreCatalog) => LibraryTargets)

// 隠しページにする・戻すアクションが、ページの id の代わりに名乗るページ: バックヤード backyard（定義の id）の、workKey のブックの中の、
// タイプが type で、fields のどのフィールドも同じ値のページ（隠れていても見えていても）。workKey の subject（レコードの種類）と backyard・type は定数で、
// workKey の id と fields の値は、その値が入っている引数の名前。当たるページがちょうど 1 枚でなければ、perform が断る（無ければ no-page）
interface BackyardPageScope<A = unknown> {
  backyard: string
  workKey: { subject: string; id: ArgsOfType<A, string> }
  type: string
  fields?: Readonly<Record<string, ArgsOfType<A, unknown>>>
}

// 表に並べたアクションの、backyardPage（引数の形を問わない形）
interface AnyBackyardPageScope {
  backyard: string
  workKey: { subject: string; id: string }
  type: string
  fields?: Readonly<Record<string, string>>
}

// 書庫の許可スコープ scope が backyardPage を名乗るなら、引数 args で、素の書庫 library の中の当たるページの id（名乗らなければ undefined）
export function backyardPagesNamed(
  scope: AnyLibraryScope | undefined,
  args: unknown,
  library: Library,
): readonly string[] | undefined {
  if (typeof scope !== "object" || !("backyardPage" in scope)) return undefined
  const { backyard, workKey, type, fields = {} } = scope.backyardPage
  const a = args as Record<string, unknown>
  const id = a[workKey.id]
  if (typeof id !== "string") return []
  const book = backyardBookOf(library, backyard, { subject: workKey.subject, id })
  if (book === undefined) return []
  const values = Object.fromEntries(Object.entries(fields).map(([field, arg]) => [field, a[arg]]))
  return pagesWantedIn(library, book, { type, fields: values }).map(p => p.id)
}

// 書庫が対象のアクションが、名指したエントリをどう変えるか
// （"copy" は、複製して隣か into の先に足す。エントリそのものは変えない。"settings" は、ステージエントリが持つ設定の項目の値だけを変える。"lock" は、ロックだけを掛け外しする。"hide" は、隠しページにする・戻すだけ）
export type EntryWhere = "all-pages" | "place" | "title" | "copy" | "settings" | "lock" | "hide"

// 書庫が対象のアクションが変える物: books は今あるブックの id と、その中の所、entries は名指したエントリと、その変え方（どのブックか、どのページに問うかは、core が出す）、
// creates は作るブック・フォルダの種類 kind と、入れるフォルダの id into（ブックを作るなら、空のブックで問う。into を書けば、書庫のフォルダなら置き場所でも問う。書かなければ置き場所では問わない）、
// pages は作るページのタイプ creates と、入れるフォルダの id into（引数が名指すときだけ。core が、ブックかその中ならそのブックに作るページのタイプで、
// ほかなら、そのタイプの空のページで問う。書庫のフォルダなら置き場所でも問う。into を省いたときにアクションが決める先には問わない）
export interface LibraryTargets {
  books: readonly { book: string; where: Where }[]
  entries?: readonly { entry: string; where: EntryWhere; into?: string }[]
  creates: readonly { kind: "book" | "folder"; into?: string }[]
  pages?: readonly { creates: string; into?: string }[]
}
// 何も作らない（LibraryTargets の creates）
export const CREATES_NOTHING: LibraryTargets["creates"] = []

// 表に並べたアクションの、書庫の許可スコープ（引数の形を問わない形）
export type AnyLibraryScope =
  | "unknown"
  | { book: string; where?: "all-pages" }
  | { books: string; where?: "all-pages" }
  | { entry: string; where: EntryWhere; into?: string }
  | { entries: string; where: EntryWhere }
  | { backyardPage: AnyBackyardPageScope; where: "hide" }
  | "create"
  | ((args: never, catalog: CoreCatalog) => LibraryTargets)

// 書庫の許可スコープから、引数 args で変えるブック（"unknown" なら null）。backyardPage は素の書庫 library で解き、当たるページがちょうど 1 枚ならそれを entry にする
export function libraryScopeOf(
  scope: AnyLibraryScope | undefined,
  args: unknown,
  catalog: CoreCatalog,
  library: Library,
): LibraryTargets | null {
  if (scope === undefined || scope === "unknown") return null
  if (typeof scope === "function")
    return (scope as (args: unknown, catalog: CoreCatalog) => LibraryTargets)(args, catalog)
  if (scope === "create") return { books: [], creates: [{ kind: "book" }] }
  if ("backyardPage" in scope) {
    const [entry, ...more] = backyardPagesNamed(scope, args, library) ?? []
    return {
      books: [],
      entries: entry !== undefined && more.length === 0 ? [{ entry, where: "hide" }] : [],
      creates: CREATES_NOTHING,
    }
  }
  const a = args as Record<string, unknown>
  const named = (one: unknown, many: unknown): string[] =>
    (many === undefined ? [one] : Array.isArray(many) ? many : []).filter((id): id is string => typeof id === "string")
  if ("entry" in scope || "entries" in scope) {
    const ids = "entry" in scope ? named(a[scope.entry], undefined) : named(undefined, a[scope.entries] ?? [])
    const into = "into" in scope && scope.into !== undefined ? a[scope.into] : undefined
    return {
      books: [],
      entries: ids.map(entry => ({ entry, where: scope.where, ...(typeof into === "string" ? { into } : {}) })),
      creates: CREATES_NOTHING,
    }
  }
  const where: Where = scope.where === "all-pages" ? { allPages: true } : {}
  const ids = "book" in scope ? named(a[scope.book], undefined) : named(undefined, a[scope.books] ?? [])
  return { books: ids.map(book => ({ book, where })), creates: CREATES_NOTHING }
}

// 許可スコープの関数が受ける、宛先の並び（ブックか、ブックの外のバインダ 1 つだけの並び）
export type ScopedLineup = Pick<BookMeta, "lineup">

// 許可スコープから、引数 args と宛先の並び book での所を出す
export function scopeOf(scope: AnyPermissionScope | undefined, args: unknown, book: ScopedLineup): Where | undefined {
  if (scope === undefined) return undefined
  if (scope === "book") return {}
  if (typeof scope === "function") return (scope as (args: unknown, book: ScopedLineup) => Where)(args, book)
  if ("pages" in scope) return {}
  const a = args as Record<string, unknown>
  const id = (k: string | undefined) => (k !== undefined && typeof a[k] === "string" ? (a[k] as string) : undefined)
  if ("entry" in scope) {
    const entry = id(scope.entry)
    return entry ? { entries: [entry] } : {}
  }
  if ("creates" in scope) {
    const creates = id(scope.creates)
    return creates ? { creates } : {}
  }
  const page = id(scope.page)
  return page ? { page } : {}
}

// 許可スコープが、ページ 1 枚ごとに問う形（pages と denied）なら、引数 args が名指すページ（id の並びか "all"）。その形でなければ null
export function pagesScopeOf(scope: AnyPermissionScope | undefined, args: unknown): "all" | readonly string[] | null {
  if (typeof scope !== "object" || !("pages" in scope)) return null
  const named = (args as Record<string, unknown>)[scope.pages]
  if (named === "all") return "all"
  return Array.isArray(named) ? named.filter((id): id is string => typeof id === "string") : null
}

// 利用者の設定の許可スコープから、引数 args で変える項目の id を出す
export function settingsScopeOf(scope: AnySettingsScope | undefined, args: unknown): readonly string[] | undefined {
  if (scope === undefined) return undefined
  if (typeof scope === "function") return (scope as (args: unknown) => readonly string[])(args)
  const values = (args as Record<string, unknown>)[scope.settings]
  return typeof values === "object" && values !== null ? Object.keys(values) : undefined
}

// 許可スコープ（ブック・ページ・書庫のどれの形も）の、id の入る引数の名前を名乗る項目（creates は作る物の名前なので数えない）
const SCOPE_ID_KEYS = ["page", "pages", "item", "items", "entry", "entries", "book", "books", "into"] as const

// 許可スコープ scope が名乗る、id の入る引数に印（idRef）を付けた形（名乗る引数が無ければ undefined）。値の文字と、並びの中の文字が id の入る所になる
// （backyardPage は、workKey の id の入る引数）
export function scopeIdArgsShape(scope: unknown): z.ZodType | undefined {
  if (typeof scope !== "object" || scope === null) return undefined
  const page = (scope as { backyardPage?: { workKey?: { id?: unknown } } }).backyardPage
  const names = [...SCOPE_ID_KEYS.map(key => (scope as Record<string, unknown>)[key]), page?.workKey?.id].filter(
    (name): name is string => typeof name === "string",
  )
  return names.length > 0 ? z.looseObject(Object.fromEntries(names.map(n => [n, idRef(z.unknown())]))) : undefined
}
