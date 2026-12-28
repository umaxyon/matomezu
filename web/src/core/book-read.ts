// 残しておいた行（置き場所から読んだまま）を、今の機能台帳で読む: 読めるブック・ページ・バインダと、読めない物とその訳（warning の番号）を分ける。
// ブックの並びの決まりは core/book.ts の物で確かめる（読む向きは、ここから book.ts への一方向）

import {
  allPagesOf,
  binderHolds,
  binderHoldsOutside,
  lineupHolds,
  lineupIds,
  pageHoldsOutsideBinder,
  pagesOf,
} from "./book"
import { type CoreCatalog, ofDisabledPlugin } from "./core-catalog"
import { rowsWithin } from "./entries"
import { enumValuesOf } from "./enum"
import {
  type AnyEntryRef,
  binderFolderOf,
  type Folder,
  type Folders,
  homeAndFoldersOf,
  isBookRole,
  type Library,
  libraryTopIdsIn,
  type MovedCode,
  namesHomeOrFolder,
  namesPageMetaRow,
  type PageMetaRow,
  type PageRow,
  pageMetaRowRead,
  type TrashRef,
} from "./folders"
import { tablesOf } from "./folders-books"
import { outsideUnreadable, rawBooksOf, rowsById } from "./folders-unreadable"
import { splitId } from "./names"
import { FAILED, matchVersions, NEWER, versionsDiffer } from "./page-versions"
import { type ItemPage, pageHolds, slideOf, walkShapes } from "./placed"
import type { AnyPage, BinderEntry, Book, OutermostSettings, UnreadableCode } from "./schema/book"
import { type Warning, warning } from "./warnings"

// 残しておいたブックを確かめる: このインスタンスのブックの形に合うものは books に、読めないものは warning にする（judgeBook の判定。1 冊に 1 つ）。
// ブックごと読めないブック（形が合わない W005・並びの決まりを守らない W006）と、先のブックがもう使っている id を持つブック（W006）はその訳で、
// 中に読めない物（ページ W027〜W029・バインダ W027〜W029）を持つブックは、最初の読めない物の訳で、読めないブックにする
// （中の読めない物は常駐が読めない物のフォルダへ移すので、残るのは移す前だけ。窓は、追加プラグインのどれかを組めなければ起動を止める）。
// 読めるが、機能台帳に無いアイテムや設定の項目を持つブックも partial に warning W007 を足す。
// 残したブックは外から来る値なので、形を確かめてから使う。読めないブックと読めない物のデータには手を付けない。
// ブックとページとバインダの id は、渡した並びの全部の中で重ならない（ページもフォルダも、ちょうど 1 つのフォルダに入る。比べるのは、読めない物を除いたブック）
export function checkBooks(
  catalog: CoreCatalog,
  saved: readonly unknown[],
): { books: Book[]; warnings: Warning[]; partial: Warning[] } {
  const judged = saved.map(b => {
    const raw = (typeof b === "object" && b !== null ? b : {}) as { id?: unknown; title?: unknown }
    const params = { book: String(raw.id ?? ""), title: typeof raw.title === "string" ? raw.title : "" }
    return { params, read: judgeBook(catalog, b) }
  })
  const distinct = new Set(distinctBooks(judged.flatMap(({ read }) => ("book" in read ? [read.book] : []))).books)
  const books: Book[] = []
  const warnings: Warning[] = []
  const partial: Warning[] = []
  for (const { params, read } of judged) {
    if (!("book" in read)) warnings.push(warning(read.code, "", params))
    else if (!distinct.has(read.book)) warnings.push(warning("W006", "", params))
    // 中に読めない物を持つブックの warning も、ほかの訳と同じに 1 冊に 1 つ（最初の物の訳。常駐はブックごとに 1 つ持つ）
    else if (read.inner.length > 0) warnings.push(...unreadableWarnings(read.inner, params).slice(0, 1))
    else {
      books.push(read.book)
      partial.push(
        ...missingWarnings(missingIn(catalog, [read.book], allPagesOf(read.book)), {
          ...params,
          kind: "book",
          id: params.book,
        }),
      )
    }
  }
  return { books, warnings, partial }
}

// 残したデータにタイプの id（文字列の type）が無いページの、warning に書くタイプ
const NO_TYPE = "(none)"

// 読めない物 1 つ（judgeBook・judgeBinder が見つけた、読めないページかバインダ）: 種類 kind と id と、それを並びに持つ物 holder（ブックかバインダの id）と、
// 理由の番号 code と、機能台帳に無いタイプの id type（W027 で、データが文字列で持つときだけ）
interface Lost {
  kind: "page" | "binder"
  id: string
  holder: string
  code: UnreadableCode
  type?: string
}

// ブック 1 冊の中の読めないページ found の warning: 番号ごとに 1 つ（タイプが無い W027 は、無いタイプごとに 1 つ）。
// 何枚かを pages に持ち（1 枚ごとには出さない）、params（ブックの id と名前）を添える
function unreadableWarnings(found: readonly Lost[], params: Readonly<Record<string, string>>): Warning[] {
  const groups = new Map<string, { code: UnreadableCode; type?: string; pages: number }>()
  for (const u of found) {
    const type = u.code === "W027" ? (u.type ?? NO_TYPE) : undefined
    const key = `${u.code} ${type ?? ""}`
    const group = groups.get(key) ?? { code: u.code, ...(type === undefined ? {} : { type }), pages: 0 }
    groups.set(key, { ...group, pages: group.pages + 1 })
  }
  return [...groups.values()].map(g =>
    warning(g.code, "", {
      ...params,
      pages: `${g.pages}`,
      ...(g.type === undefined ? {} : { type: g.type }),
    }),
  )
}

// 読めたブックの並び books のうち、先のブックがもう使っている id（ブック・ページ・バインダの id）を持たないブックと、持つブックの warning（W006。読めないブックにする）。
// ページもフォルダも、ちょうど 1 つのフォルダに入り、id は全部の中で重ならない
export function distinctBooks(books: readonly Book[]): { books: Book[]; warnings: Warning[] } {
  const taken = new Set<string>()
  const kept: Book[] = []
  const warnings: Warning[] = []
  for (const book of books) {
    const ids = [book.id, ...lineupIds(book)]
    if (ids.some(id => taken.has(id))) warnings.push(warning("W006", "", { book: book.id, title: book.title }))
    else {
      for (const id of ids) taken.add(id)
      kept.push(book)
    }
  }
  return { books: kept, warnings }
}

// 残したページ 1 枚（形を確かめる前）を今の機能台帳で読んだ物の覚え: 読めたら読んだページ、読めなければその理由の warning の番号
// （同じ値は覚えておき、読めるかの確かめとタイプの決まりの確かめを繰り返さない）
// 覚えは形ごとに分ける（同じページの値が、ブックの外のページ 1 枚としても、ブックかバインダの中のページとしても確かめられる）
const pageChecks = new WeakMap<CoreCatalog, WeakMap<object, AnyPage | UnreadableCode>>()
const outermostPageChecks = new WeakMap<CoreCatalog, WeakMap<object, AnyPage | UnreadableCode>>()
const pageChecksOf = (catalog: CoreCatalog, asOutermost = false) =>
  keptFor(asOutermost ? outermostPageChecks : pageChecks, catalog)

// 機能台帳 catalog の覚え（無ければ作る。機能台帳を組み直すと、新しい台帳の覚えになる）
function keptFor<T>(all: WeakMap<CoreCatalog, WeakMap<object, T>>, catalog: CoreCatalog): WeakMap<object, T> {
  let kept = all.get(catalog)
  if (!kept) {
    kept = new WeakMap()
    all.set(catalog, kept)
  }
  return kept
}

// 残したブック（形を確かめる前）が、ブックの形に合い、どのページもタイプが機能台帳に在ってタイプの決まりを守れば、読んだブック。そうでなければ null
// （null のときは、ページごとに確かめて読めないページを探す）
function wholeBook(catalog: CoreCatalog, saved: unknown): Book | null {
  // 定義と違う版のページがあれば、ページごとに版を合わせて読む
  if (rawPagesIn(saved).some(p => versionsDiffer(catalog, p))) return null
  const parsed = catalog.bookSchema.safeParse(saved)
  if (!parsed.success) return null
  const book = parsed.data as Book
  // 形に合ったので、残したページは読んだページと同じ順に並ぶ
  const raw = (saved as { lineup: readonly { kind: string; lineup?: readonly object[] }[] }).lineup.flatMap(
    (e): readonly object[] => (e.kind === "binder" ? (e.lineup ?? []) : e.kind === "page" ? [e] : []),
  )
  const kept = pageChecksOf(catalog)
  return pagesOf(book).every((page, i) => {
    const from = raw[i]
    const hit = from && kept.get(from)
    if (hit && typeof hit !== "string") return true
    const held = typeRulesHold(catalog, page as AnyPage)
    if (held && from) kept.set(from, page as AnyPage)
    return held
  })
    ? book
    : null
}

// ページ 1 枚 page が、機能台帳のそのタイプのページの形に合い、タイプの決まりと、つなぐものの定義の決まりを守っているか（ブックに入っていないページの確かめ）。
// asOutermost は、ブックの外のページ 1 枚か（true なら、ステージエントリが持つ設定の項目の値も受ける形。ブックの外のバインダの中のページは false）
export const pageSettles = (catalog: CoreCatalog, page: object, asOutermost: boolean): boolean =>
  typeof pageRead(catalog, page, asOutermost) !== "string"

// 残したページ 1 枚 page を、そのタイプのページの形で読んだページ（ブックに入っていないページを読む。読めなければ undefined）。asOutermost は pageSettles と同じ
export function readablePage(catalog: CoreCatalog, page: object, asOutermost: boolean): AnyPage | undefined {
  const read = pageRead(catalog, page, asOutermost)
  return typeof read === "string" ? undefined : read
}

// 残したページ 1 枚 page が読めないときの訳の番号（読めれば null）。asOutermost は pageSettles と同じ
export function unreadableCodeOf(catalog: CoreCatalog, page: object, asOutermost: boolean): UnreadableCode | null {
  const read = pageRead(catalog, page, asOutermost)
  return typeof read === "string" ? read : null
}

// 残したページ 1 枚（形を確かめる前）を、そのタイプのページの形で読んだページ。読めなければ、その理由の warning の番号（覚えから引く）。
// asOutermost が true なら、ブックの外のページ 1 枚の形で読む
function pageRead(catalog: CoreCatalog, page: object, asOutermost = false): AnyPage | UnreadableCode {
  const kept = pageChecksOf(catalog, asOutermost)
  const hit = kept.get(page)
  if (hit) return hit
  const made = readPage(catalog, page, asOutermost)
  kept.set(page, made)
  return made
}

function readPage(catalog: CoreCatalog, saved: object, asOutermost: boolean): AnyPage | UnreadableCode {
  // 形を確かめる前に、定義の版に合わせる（古い版は移し替え、定義より新しい版と移し替えが投げた物は、元のデータのまま読めない物）
  const matched = matchVersions(catalog, saved as Readonly<Record<string, unknown>>)
  if (matched === NEWER) return "W041"
  if (matched === FAILED) return "W028"
  const page = matched.page
  const type = (page as { type?: unknown }).type
  const def = typeof type === "string" ? catalog.pageTypes.get(type) : undefined
  const schemas = asOutermost ? catalog.outermostPageSchemas : catalog.pageSchemas
  const schema = typeof type === "string" ? schemas.get(type) : undefined
  const parsed = schema?.safeParse(page)
  if (!def || !parsed) return "W027"
  if (!parsed.success) return "W028"
  const read = parsed.data as AnyPage
  return typeRulesHold(catalog, read) ? read : "W029"
}

// 残したブック saved（形を確かめる前）の並びの、ページの値（バインダの中のページと、バインダ背景のページも）
function rawPagesIn(saved: unknown): Readonly<Record<string, unknown>>[] {
  const lineup = (saved as { lineup?: unknown } | null)?.lineup
  if (!Array.isArray(lineup)) return []
  return lineup.flatMap((e): Readonly<Record<string, unknown>>[] =>
    typeof e !== "object" || e === null
      ? []
      : e.kind === "binder"
        ? [
            ...(Array.isArray(e.lineup) ? e.lineup.filter((p: unknown) => typeof p === "object" && p !== null) : []),
            ...(typeof e.background === "object" && e.background !== null ? [e.background] : []),
          ]
        : e.kind === "page"
          ? [e]
          : [],
  )
}

// 形を読んだページ page が、そのタイプが機能台帳に在り、タイプの決まり（holds）と、つなぐものの定義の決まりを守るか（読めるかの決まりの確かめは、ここ 1 つ）
function typeRulesHold(catalog: CoreCatalog, page: AnyPage): boolean {
  const def = catalog.pageTypes.get(page.type)
  return def !== undefined && (def.holds?.(page, catalog) ?? true) && pageHolds(catalog, page as ItemPage)
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

// 中身の無い、id だけのエントリ（行の無い物を指したまま組まれた物）か
const idOnly = (e: unknown): boolean => isRecord(e) && Object.keys(e).length === 2 && typeof e.id === "string"

// 機能台帳に無いタイプの id を、データが文字列で持つときだけ添える
const typeIn = (raw: Readonly<Record<string, unknown>>, key: "type" | "pageType") =>
  typeof raw[key] === "string" ? { type: raw[key] as string } : {}

// 残したページ 1 枚 raw（形を確かめる前）を今の機能台帳で読んだページか、読めない訳の番号（ページの種類でなければ、形に合わない W028）
const judgePage = (
  catalog: CoreCatalog,
  raw: Readonly<Record<string, unknown>>,
  asOutermost = false,
): AnyPage | UnreadableCode => (raw.kind === "page" ? pageRead(catalog, raw, asOutermost) : "W028")

// 残したバインダ 1 つ raw（並びのエントリの形で、中のページは中身ごと。形を確かめる前）を今の機能台帳で読んだ物。
// バインダごと読めなければ、その訳: 形に合わない W028・入れるタイプが機能台帳に無い W027・読めるページだけでバインダの決まりを守らない W029。
// 読めれば、読めるページだけのバインダと、中の読めないページ。asOutermost は、ブックの外のバインダか（true なら、ステージエントリが持つ設定の項目の値を受ける。
// ブックの中のバインダは、機能台帳に在る設定の項目の値を持てば形に合わない）
type BinderRead = { code: UnreadableCode; type?: string } | { binder: BinderEntry; inner: Lost[] }
function judgeBinder(catalog: CoreCatalog, raw: Readonly<Record<string, unknown>>, asOutermost = false): BinderRead {
  const pages = Array.isArray(raw.lineup) ? (raw.lineup as unknown[]) : undefined
  const { kind: _, ...fields } = raw
  const refOf = (p: unknown) => (isRecord(p) && typeof p.id === "string" ? { kind: "page", id: p.id } : p)
  const refs = pages?.map(refOf)
  const background = raw.background === undefined ? {} : { background: refOf(raw.background) }
  const row = binderFolderOf({ ...fields, folderRole: "binder", lineup: refs, ...background })
  if (!row || !pages?.every(isRecord) || (raw.background !== undefined && !isRecord(raw.background)))
    return { code: "W028" }
  const shape = asOutermost ? catalog.outermostSettingsSchema : catalog.innerBinderSettingsSchema
  const settings = shape.safeParse(row.settings)
  if (!settings.success) return { code: "W028" }
  if (!catalog.pageTypes.has(row.pageType)) return { code: "W027", type: row.pageType }
  const inner: Lost[] = []
  const kept: AnyPage[] = []
  for (const p of pages) {
    const read = judgePage(catalog, p)
    if (typeof read !== "string") kept.push(read)
    else
      inner.push({
        kind: "page",
        id: p.id as string,
        holder: row.id,
        code: read,
        ...(read === "W027" ? typeIn(p, "type") : {}),
      })
  }
  // バインダ背景のページは、バインダの一部（読めなければ、バインダごと読めない）
  // 定義より新しい版の物を持てば、新しい版の訳（W041）のまま
  const back = raw.background === undefined ? undefined : judgePage(catalog, raw.background)
  if (back === "W041") return { code: "W041" }
  if (typeof back === "string") return { code: "W029" }
  const binder: BinderEntry = {
    kind: "binder",
    id: row.id,
    title: row.title,
    pageType: row.pageType,
    lineup: kept,
    ...(back ? { background: back } : {}),
    ...(row.settings ? { settings: settings.data as OutermostSettings } : {}),
  }
  return binderHolds(catalog, binder) ? { binder, inner } : { code: "W029" }
}

// バインダに入らずに置いたページ 1 枚 raw（ブックの並びに直に置いた物か、asOutermost ならブックの外〈書庫ホーム・ゴミ箱・フォルダの直下〉の物）を読んだページか、読めない訳の番号:
// judgePage に、まとまるタイプ（grouping が binder）のページはバインダの外に置かない決まりを足した物（破れば W029）
function judgeLoosePage(
  catalog: CoreCatalog,
  raw: Readonly<Record<string, unknown>>,
  asOutermost: boolean,
): AnyPage | UnreadableCode {
  const read = judgePage(catalog, raw, asOutermost)
  return typeof read === "string" || pageHoldsOutsideBinder(catalog, read) ? read : "W029"
}

// ブックの外のバインダ 1 つ raw を読んだ物: judgeBinder に、空でない決まり（binderHoldsOutside）を足した物。空なら W029、中のページが 1 枚も読めなければ、最初のページの訳でバインダごと読めない
function judgeOutsideBinder(catalog: CoreCatalog, raw: Readonly<Record<string, unknown>>): BinderRead {
  const read = judgeBinder(catalog, raw, true)
  if ("code" in read || binderHoldsOutside(catalog, read.binder)) return read
  const [first] = read.inner
  if (!first) return { code: "W029" }
  return { code: first.code, ...(first.type === undefined ? {} : { type: first.type }) }
}

// 残したブック 1 冊 raw（並びにページとバインダの中身ごと持つ形。形を確かめる前）を今の機能台帳で読んだ物。読めるかの判定は、画面もホストもこれ 1 つで決める（窓が中身を持っていない行を含むブックは判じない。readLibrary）。
// ブックごと読めなければ、その訳: 読めない物を除いてもブックの形に合わない・行の無い物を指したまま組まれている W005／並びの決まりを守らない W006。
// 読めれば、読めない物を除いたブックと、中の読めない物（ページ・バインダ。外側の 1 つだけ。バインダごと読めないバインダの中のページは数えない）
// 同じ値は覚えておき、確かめ直さない（窓は知らせを受けるたびに書庫を読み直すが、変わらないブックの行は同じ値のまま）
type BookRead = { code: MovedCode } | { book: Book; inner: readonly Lost[] }
const bookChecks = new WeakMap<CoreCatalog, WeakMap<object, BookRead>>()
function judgeBook(catalog: CoreCatalog, raw: unknown): BookRead {
  if (typeof raw !== "object" || raw === null) return readBook(catalog, raw)
  const kept = keptFor(bookChecks, catalog)
  const hit = kept.get(raw)
  if (hit) return hit
  const made = readBook(catalog, raw)
  kept.set(raw, made)
  return made
}

function readBook(catalog: CoreCatalog, raw: unknown): BookRead {
  // 読めない物の無いブックは、ブックの形で 1 回確かめるだけで済ませる（ページごとには確かめ直さない）
  const whole = wholeBook(catalog, raw)
  if (whole && lineupHolds(catalog, whole)) return { book: whole, inner: [] }
  if (!isRecord(raw) || !Array.isArray(raw.lineup)) return { code: "W005" }
  const entries = raw.lineup as unknown[]
  const missing = (e: unknown) =>
    idOnly(e) || (isRecord(e) && e.kind === "binder" && Array.isArray(e.lineup) && e.lineup.some(idOnly))
  if (entries.some(missing)) return { code: "W005" }
  const holder = typeof raw.id === "string" ? raw.id : ""
  const inner: Lost[] = []
  const lineup: unknown[] = []
  for (const e of entries) {
    if (isRecord(e) && e.kind === "page" && typeof e.id === "string") {
      const read = judgeLoosePage(catalog, e, false)
      if (typeof read !== "string") lineup.push(read)
      else inner.push({ kind: "page", id: e.id, holder, code: read, ...(read === "W027" ? typeIn(e, "type") : {}) })
    } else if (isRecord(e) && e.kind === "binder" && typeof e.id === "string") {
      const read = judgeBinder(catalog, e)
      if ("code" in read) inner.push({ kind: "binder", id: e.id, holder, ...read })
      else {
        inner.push(...read.inner)
        // 中のページは、読んだ物（版を移し替えた物は、移し替えた形）
        const kept = new Map(read.binder.lineup.map(p => [p.id, p]))
        lineup.push({
          ...e,
          lineup: (e.lineup as unknown[]).flatMap(p => (isRecord(p) ? (kept.get(p.id as string) ?? []) : [])),
          ...(read.binder.background ? { background: read.binder.background } : {}),
        })
      }
    } else lineup.push(e)
  }
  const parsed = catalog.bookSchema.safeParse({ ...raw, lineup })
  if (!parsed.success) return { code: "W005" }
  const book = parsed.data as Book
  return lineupHolds(catalog, book) ? { book, inner } : { code: "W006" }
}

// ステージエントリ holders（ブック。ブックの外のページだけなら空）とページ pages が持つ、機能台帳に無いアイテム（どの深さの子の形も）と設定の項目の id（重ねずに、見つけた順）。
// 無効のプラグインの物は除く
function missingIn(catalog: CoreCatalog, holders: readonly object[], pages: readonly ItemPage[]): string[] {
  const found = new Set<string>()
  const settingsOf = (o: object) => Object.keys((o as { settings?: object }).settings ?? {})
  for (const h of holders) for (const k of settingsOf(h)) if (!catalog.settings.has(k)) found.add(k)
  for (const page of pages) {
    for (const k of settingsOf(page)) if (!catalog.settings.has(k)) found.add(k)
    for (const i of page.items ?? []) if (!catalog.items.has(i.item)) found.add(i.item)
    for (const { shape } of walkShapes(page)) if (!catalog.items.has(shape.item)) found.add(shape.item)
    for (const s of slideOf(page)) if (!catalog.items.has(s.item)) found.add(s.item)
  }
  return [...found].filter(id => !ofDisabledPlugin(catalog, id))
}

// 機能台帳に無い物の id missing の warning W007（無ければ空。最初の物の持ち主のプラグインの warning）。params（ブックかブックの外のページの id と名前）を添える
function missingWarnings(missing: readonly string[], params: Readonly<Record<string, string>>): Warning[] {
  const [first] = missing
  return first ? [warning("W007", splitId(first).owner ?? "", { ...params, missing: missing.join(", ") })] : []
}

// ブックの外のページ saved（置き場所から読んだまま）のうち、読めるが、機能台帳に無いアイテムや設定の項目を持つページの warning W007（ページごとに 1 つ。読めないページには出さない）。
// 置き場所を受けないので、ブックの外のページ 1 枚の形で読む（ブックの外のバインダの中のページが置き場所に合わない値を持つかは、書庫を読む所 readLibrary が決める）
export function checkOutsidePages(catalog: CoreCatalog, saved: readonly unknown[]): Warning[] {
  return saved.flatMap(p => {
    const page =
      typeof p === "object" && p !== null ? (readablePage(catalog, p, true) as ItemPage | undefined) : undefined
    if (!page) return []
    const params = { kind: "page", id: page.id, title: page.title }
    return missingWarnings(missingIn(catalog, [], [page]), params)
  })
}

// 残しておいたブックのうち、読めるものだけ（checkBooks の books）
export const restoreBooks = (catalog: CoreCatalog, saved: readonly unknown[]): Book[] =>
  checkBooks(catalog, saved).books

// 置き場所から読んだままの行を、今の機能台帳で読んだ書庫。library は書庫の表、books・warnings・partial は checkBooks と同じ（読めるブック・読めないブック・読めるブックの中の問題）、
// catalogHidden は、窓（window）が、配布元の登録が無いので表に入れなかったブックと、その中の物（ページ・バインダ・背景）の id（窓でなければ空）
export interface CheckedLibrary {
  library: Library
  books: readonly Book[]
  warnings: readonly Warning[]
  partial: readonly Warning[]
  catalogHidden: readonly string[]
}

// 置き場所から読んだままのページの行 pageRows とフォルダの行 folderRows を、今の機能台帳で読んだ書庫の表と問題。
// 表に入るのは、読めるブック（checkBooks。ブックの中の読み方も同じ）を分けた行と、形に合う書庫ホーム・ゴミ箱・フォルダと、それらが直に持つブックの外のページとブックの外のバインダ。
// ブックの外のページは、そのタイプのページの形で読め、まとまるタイプでないときだけ入れる（読めなければ入れず、残したデータには手を付けない）。
// ブックの外のバインダは、形に合い、中のページの行が全部在って読め、バインダの決まりを守り、空でないときだけ、中のページごと入れる。
// 入らなかった物を指す並びは、表に無い物を指すので、木の決まりが破れて見える（書庫が対象のアクションは断られる）。
// どのフォルダにも持たれていないページの行と、読めないブックの行と、読めない物のフォルダの行とその中の物の行は、表に入れない。
// unreadable は、ほかで読めないと決まったブックの id（常駐が決めた物）。それらは判じずに外す（id の重なりを比べる前に外し、どちらを読めないとするかを常駐の決めに揃える）。warnings には入らない。
// metaRows を渡すのは、窓と、書庫から名前だけを読むアクションだけのバルクを行う常駐（ページはページメタだけの行で受ける）: 中身を持っていない行（ページメタだけの行）を含むブック・ブックの外のページ・
// ブックの外のバインダは、読めるかを判じず（常駐が決める）、形だけを確かめて行のまま表に入れる（metaRowsOf。確かめに落ちた物は入れず、warning も出さない）。ブックは組まない。
// 渡さなければ、そうした行は形に合わない物として判じる
export function readLibrary(
  catalog: CoreCatalog,
  allPages: readonly unknown[],
  allFolders: readonly unknown[],
  given: { unreadable?: ReadonlySet<string>; metaRows?: true; window?: true } = {},
): CheckedLibrary {
  const { unreadable = new Set<string>(), metaRows } = given
  const { pageRows, folderRows } = outsideUnreadable(allPages, allFolders)
  const open = homeAndFoldersOf(folderRows)
  // 登録が無い間も原本は保管する。窓は中身を持たず、再び組んだときに常駐から読み直す。
  const skipped = new Set(unreadable)
  const hiddenBooks = given.window ? Object.keys(catalogBooksOf(catalog, open).hidden) : []
  for (const id of hiddenBooks) skipped.add(id)
  const catalogHidden = hiddenBooks.length === 0 ? [] : idsWithin(folderRows, hiddenBooks)
  const all = rawBooksOf(pageRows, folderRows).filter(b => !skipped.has(String((b as { id?: unknown } | null)?.id)))
  const unheld = metaRows ? all.filter(hasMetaRow) : []
  const checked = checkBooks(catalog, unheld.length > 0 ? all.filter(b => !unheld.includes(b)) : all)
  const tables = tablesOf(checked.books)
  if (open.length === 0 && unheld.length === 0) return { library: tables, ...checked, catalogHidden }
  const pages: Record<string, PageRow> = { ...tables.pages }
  const folders: Record<string, Folder> = { ...tables.folders }
  const pageRow = rowsById(pageRows)
  const folderRow = rowsById(folderRows)
  // 表にもう在る id は上書きしない
  const put = (rows: MetaRows | undefined) => {
    if (!rows || [...rows.folders, ...rows.pages].some(r => Object.hasOwn(folders, r.id) || Object.hasOwn(pages, r.id)))
      return
    for (const f of rows.folders) folders[f.id] = f
    for (const p of rows.pages) pages[p.id] = p
  }
  for (const b of unheld) put(metaBookRowsOf(catalog, b, folderRow))
  for (const f of open) folders[f.id] = f
  for (const f of open)
    for (const r of f.lineup) {
      if (r.kind === "page") {
        // 行が無い・もう表に在る物は読まない（2 度持たれた物と行の無い物は、木の決まりが見る）
        const raw = pageRow.get(r.id)
        if (!raw || Object.hasOwn(pages, r.id)) continue
        if (metaRows && namesPageMetaRow(raw)) {
          const meta = metaRowRead(catalog, raw)
          if (meta && pageHoldsOutsideBinder(catalog, meta)) pages[r.id] = meta
          continue
        }
        const page = judgeLoosePage(catalog, raw, true)
        if (typeof page !== "string") pages[r.id] = page as PageRow
      }
      if (r.kind !== "binder" || Object.hasOwn(folders, r.id)) continue
      const row = folderRow.get(r.id)
      if (row?.folderRole !== "binder") continue
      const inside = (Array.isArray(row.lineup) ? (row.lineup as unknown[]) : []).map(p =>
        isRecord(p) && typeof p.id === "string" ? pageRow.get(p.id) : undefined,
      )
      const backId = isRecord(row.background) ? row.background.id : undefined
      const background = typeof backId === "string" ? pageRow.get(backId) : undefined
      if (inside.some(p => p === undefined || Object.hasOwn(pages, p.id as string))) continue
      if (row.background !== undefined && (!background || Object.hasOwn(pages, background.id as string))) continue
      const { folderRole: _, ...fields } = row
      const raw = { ...fields, kind: "binder", lineup: inside, ...(background ? { background } : {}) }
      if (metaRows && hasMetaRow(raw)) {
        put(metaBinderRowsOf(catalog, raw, folderRow, true))
        continue
      }
      const binder = judgeOutsideBinder(catalog, raw)
      if ("code" in binder || binder.inner.length > 0) continue
      folders[r.id] = binderFolderOf(row) as Folder
      for (const p of binder.binder.lineup) pages[p.id] = p as PageRow
      if (binder.binder.background) pages[binder.binder.background.id] = binder.binder.background as PageRow
    }
  return { library: { pages, folders }, ...checked, catalogHidden }
}

// 形を確かめる前のフォルダの行 rows での、ブック books と、その中の物の id（並びの形でない行の中は見ない）
function idsWithin(rows: readonly unknown[], books: readonly string[]): string[] {
  const sound = [...rowsById(rows)].filter(([, f]) => Array.isArray(f.lineup) && f.lineup.every(isRecord))
  const folders = Object.fromEntries(sound) as unknown as Folders
  return books.flatMap(id => {
    const { pages, folders: holders } = rowsWithin(folders, id)
    return [...holders, ...pages]
  })
}

// 中身を持っていない行を含む物を、行のまま表に入れるときの行（フォルダの行とページの行）
interface MetaRows {
  folders: Folder[]
  pages: PageRow[]
}

// 組んだブックかバインダ raw（rawBooksOf の形。並びはページとバインダの中身ごと）の並びに、中身を持っていない行が在るか（バインダの中も見る）
const hasMetaRow = (raw: unknown): boolean =>
  isRecord(raw) &&
  Array.isArray(raw.lineup) &&
  (namesPageMetaRow(raw.background) ||
    raw.lineup.some(e => namesPageMetaRow(e) || (isRecord(e) && e.kind === "binder" && hasMetaRow(e))))

// 中身を持っていないページの行 raw を今の機能台帳で読んだ物（形に合わなければ undefined）。同じ値は覚えておき、確かめ直さない
const metaRowChecks = new WeakMap<CoreCatalog, WeakMap<object, { row: PageMetaRow | undefined }>>()
function metaRowRead(catalog: CoreCatalog, raw: object): PageMetaRow | undefined {
  const kept = keptFor(metaRowChecks, catalog)
  const hit = kept.get(raw) ?? { row: pageMetaRowRead(catalog.pageTypes, raw) }
  kept.set(raw, hit)
  return hit.row
}

// 並びのページ raws を、中身を持っていない行はその形で、持っている行は judgePage で読んだ物（type を渡せば、どれもそのタイプ）。1 つでも読めなければ undefined
function metaPagesOf(catalog: CoreCatalog, raws: readonly unknown[], type?: string): PageRow[] | undefined {
  const read: PageRow[] = []
  for (const raw of raws) {
    if (!isRecord(raw)) return undefined
    const page = namesPageMetaRow(raw) ? metaRowRead(catalog, raw) : judgePage(catalog, raw)
    if (page === undefined || typeof page === "string" || (type !== undefined && page.type !== type)) return undefined
    read.push(page)
  }
  return read
}

// 中身を持っていない行を含むバインダ raw（並びのエントリの形で、中のページは中身ごと）の行: バインダの行の形・設定の項目の値の形・入れるタイプが機能台帳に在ること・
// 中のページが読めて入れるタイプであることを確かめる（judgeBinder の、中身を持っていない行を受ける物）。outside なら、ブックの外のバインダ（空でない決まりも見る）
function metaBinderRowsOf(
  catalog: CoreCatalog,
  raw: Readonly<Record<string, unknown>>,
  folderRow: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
  outside = false,
): MetaRows | undefined {
  const row = binderFolderOf(folderRow.get(String(raw.id)))
  if (!row || !Array.isArray(raw.lineup)) return undefined
  const shape = outside ? catalog.outermostSettingsSchema : catalog.innerBinderSettingsSchema
  if (!shape.safeParse(row.settings).success || !catalog.pageTypes.has(row.pageType)) return undefined
  const pages = metaPagesOf(catalog, raw.lineup, row.pageType)
  if (!pages || (outside && pages.length === 0)) return undefined
  const background = raw.background === undefined ? [] : metaPagesOf(catalog, [raw.background], row.pageType)
  if (!background || (row.background === undefined) !== (background.length === 0)) return undefined
  return { folders: [row as Folder], pages: [...pages, ...background] }
}

// 中身を持っていない行を含むブック raw（rawBooksOf の形）の行: 中身を持っていない行と、それを含むバインダの中身を除いた形をブックの形で確かめ、
// 除いた物を metaPagesOf・metaBinderRowsOf で確かめる
function metaBookRowsOf(
  catalog: CoreCatalog,
  raw: unknown,
  folderRow: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
): MetaRows | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.lineup)) return undefined
  const book = folderRow.get(String(raw.id))
  if (book?.folderRole !== "book") return undefined
  // 中身を持っていない行を含むバインダは、並びとバインダ背景を除いた形で確かめる
  const bare = ({ background: _, ...binder }: Readonly<Record<string, unknown>>) => ({ ...binder, lineup: [] })
  const frame = raw.lineup.flatMap(e =>
    namesPageMetaRow(e) ? [] : isRecord(e) && e.kind === "binder" && hasMetaRow(e) ? [bare(e)] : [e],
  )
  if (!catalog.bookSchema.safeParse({ ...raw, lineup: frame }).success) return undefined
  const rows: MetaRows = { folders: [book as unknown as Folder], pages: [] }
  for (const e of raw.lineup) {
    if (!isRecord(e)) return undefined
    const got =
      e.kind === "binder"
        ? metaBinderRowsOf(catalog, e, folderRow)
        : e.kind === "page"
          ? { folders: [], pages: metaPagesOf(catalog, [e]) }
          : { folders: [], pages: [] }
    if (!got?.pages) return undefined
    rows.folders.push(...got.folders)
    rows.pages.push(...got.pages)
  }
  return rows
}

// 読めない物 1 つ（読めない物のフォルダへ移す単位）: 在る所 holder（フォルダの id）の並びのエントリ element（置き場所から読んだまま。ゴミ箱の中なら TrashRef）と、理由の番号 code と、
// 機能台帳に無いタイプの id type（W027 で、行が文字列で持つときだけ）
export interface UnreadableUnit {
  element: AnyEntryRef | TrashRef
  holder: string
  code: MovedCode
  type?: string
}

// 置き場所から読んだままの行 pageRows・folderRows のうち、今の機能台帳で読めない物の全部（書庫ホームとゴミ箱から木をたどった順）。
// 読めるかは judgeBook・judgeBinder の判定（checkBooks と同じ）で、外側の物を 1 つだけ数える: ブックの外のページとバインダはそれぞれ、
// ブックは、ブックごと読めなければブックごと（中の物は数えない）、読めればその中の読めない物を。先に数えたブック（フォルダの行の順）と id が重なるブックは、ブックごと（W006）。
// 木の決まりを破る物（行の無いエントリ・種類と役の合わないエントリ・どこにも持たれていない行）と、読めない物のフォルダの中の物は数えない
export function unreadableUnitsOf(
  catalog: CoreCatalog,
  pageRows: readonly unknown[],
  folderRows: readonly unknown[],
): UnreadableUnit[] {
  const page = rowsById(pageRows)
  const folder = rowsById(folderRows)
  const raws = rowsById(rawBooksOf(pageRows, folderRows))
  const order = new Map([...folder.keys()].map((id, i) => [id, i]))
  const units: UnreadableUnit[] = []
  const passed = new Set<string>()
  const books: { book: Book; unit: UnreadableUnit; inner: UnreadableUnit[]; at: number }[] = []
  const unitOf = (l: Lost): UnreadableUnit => ({
    element: l.kind === "page" ? { kind: "page", id: l.id } : { kind: "binder", id: l.id },
    holder: l.holder,
    code: l.code,
    ...(l.type === undefined ? {} : { type: l.type }),
  })
  const refsIn = (row: Readonly<Record<string, unknown>> | undefined): unknown[] =>
    Array.isArray(row?.lineup) ? (row.lineup as unknown[]) : []
  // 並び lineup が指すページとバインダ（その中のページも）の行が、全部在るか
  const rowsThere = (lineup: readonly unknown[]): boolean =>
    lineup.every(e => {
      const r = refOf(e, true)
      if (r?.kind === "page") return page.has(r.id)
      if (r?.kind !== "binder") return true
      const binder = folder.get(r.id)
      const back = binder?.background
      return (
        binder?.folderRole === "binder" &&
        refsIn(binder).every(p => !idOnly(p) || page.has((p as { id: string }).id)) &&
        (!idOnly(back) || page.has((back as { id: string }).id))
      )
    })
  // 行のバインダ row を、中のページを中身にした並びのエントリの形にした物
  const binderOf = (row: Readonly<Record<string, unknown>>) => {
    const { folderRole: _, ...fields } = row
    return {
      ...fields,
      kind: "binder",
      lineup: refsIn(row).map(p => (idOnly(p) ? (page.get((p as { id: string }).id) ?? p) : p)),
      ...(idOnly(row.background)
        ? { background: page.get((row.background as { id: string }).id) ?? row.background }
        : {}),
    }
  }
  const visit = (id: string) => {
    if (passed.has(id)) return
    passed.add(id)
    const row = folder.get(id)
    if (!row || !namesHomeOrFolder(row) || !Array.isArray(row.lineup)) return
    for (const e of row.lineup as unknown[]) {
      const r = refOf(e, true)
      if (!r) continue
      const element = e as AnyEntryRef | TrashRef
      if (r.kind === "folder") visit(r.id)
      else if (!rowsThere([{ kind: r.kind, id: r.id }])) continue
      else if (r.kind === "page") {
        const raw = page.get(r.id) as Readonly<Record<string, unknown>>
        const read = judgeLoosePage(catalog, raw, true)
        if (typeof read === "string")
          units.push({ element, holder: id, code: read, ...(read === "W027" ? typeIn(raw, "type") : {}) })
      } else if (r.kind === "binder") {
        const read = judgeOutsideBinder(catalog, binderOf(folder.get(r.id) as Readonly<Record<string, unknown>>))
        if ("code" in read) units.push({ element, holder: id, ...read })
        else units.push(...read.inner.map(unitOf))
      } else {
        const book = folder.get(r.id)
        if (!book || !isBookRole(book.folderRole)) continue
        if (!rowsThere(refsIn(book))) continue
        const read = judgeBook(catalog, raws.get(r.id))
        if (!("book" in read)) units.push({ element, holder: id, code: read.code })
        else
          books.push({
            book: read.book,
            unit: { element, holder: id, code: "W006" },
            inner: read.inner.map(unitOf),
            at: order.get(r.id) ?? 0,
          })
      }
    }
  }
  for (const id of libraryTopIdsIn(folder)) visit(id)
  // id の重なりは、checkBooks と同じに、フォルダの行の順で先のブックを残す
  books.sort((a, b) => a.at - b.at)
  const distinct = new Set(distinctBooks(books.map(b => b.book)).books)
  for (const b of books) {
    if (distinct.has(b.book)) units.push(...b.inner)
    else units.push(b.unit)
  }
  // 2 度持たれた物は、木の決まりを破る物なので数えない
  const held = new Map<string, number>()
  for (const f of folder.values())
    for (const e of refsIn(f)) {
      const r = refOf(e, true)
      if (r) held.set(r.id, (held.get(r.id) ?? 0) + 1)
    }
  return units.filter(u => held.get(u.element.id) === 1)
}

// 並びのエントリ e が指す物の種類と id（id だけのエントリでなければ undefined。trash なら、ゴミ箱の並びのエントリの入れた時刻と元の列も許す）
function refOf(e: unknown, trash = false): AnyEntryRef | undefined {
  if (typeof e !== "object" || e === null) return undefined
  const { kind, id } = e as { kind?: unknown; id?: unknown }
  if (!trash && Object.keys(e).length !== 2) return undefined
  if (typeof id !== "string" || id === "") return undefined
  return kind === "page" || kind === "binder" || kind === "book" || kind === "folder"
    ? ({ kind, id } as AnyEntryRef)
    : undefined
}

// 配布元を判定し、登録が無い間は原本を隠す。窓と常駐が同じ行から決める。
export function catalogBooksOf(catalog: CoreCatalog, folders: readonly Folder[]) {
  const hidden: Record<string, true> = {}
  const providers: Record<string, string> = {}
  for (const f of folders) {
    if (f.folderRole !== "backyard") continue
    const required = catalog.backyards.get(f.backyard)?.requiresValue
    if (!required) continue
    const ids = new Set(enumValuesOf(catalog, required).map(v => v.id))
    for (const e of f.lineup) {
      providers[e.id] = splitId(e.workKey.id).owner ?? ""
      if (e.workKey.subject !== required || !ids.has(e.workKey.id)) hidden[e.id] = true
    }
  }
  return { hidden, providers }
}
