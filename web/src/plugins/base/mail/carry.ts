// 運搬ファイルの中身: 書庫のページ・バインダ・ブック 1 つ（main）と、それを描くのに使うページと参照エントリの指す先（together）を 1 つの JSON にまとめる（packedForMail）のと、
// 届いた中身を今の定義の版に直して書庫に置く（placedCarried）。
// ページの中の物の id は変えない（グラフの列のように、形が指す先の中の id を素の文字で持つことがある）。変えるのはページ・バインダ・ブック・参照エントリの id と、
// 送る物どうしの指し先だけ。隠しページ・ロック・アノテーション・workKey は入れない
import { z } from "zod"
import { type CarryPacked, pageAssets } from "../../../core/assets"
import { readLibrary } from "../../../core/book-read"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ActionContext, Declined } from "../../../core/def/action"
import { freeTitle, titlesIn } from "../../../core/entry-titles"
import { HOME_ID, isHeld, type Library } from "../../../core/folders"
import { binderEntryOf, bookOf, recordsOf } from "../../../core/folders-books"
import { libraryWithoutHiddenOf } from "../../../core/hidden-library"
import { splitId } from "../../../core/names"
import { FAILED, matchVersions, NEWER } from "../../../core/page-versions"
import { type ItemPage, pagesDrawnOn } from "../../../core/placed"
import { inSight } from "../../../core/references"
import type { AnyPage, BinderEntry, Book, LineupEntry } from "../../../core/schema/book"
import { renamedRefs } from "../examples/examples"
import { kit } from "../kit"
import { withDateFolder } from "../library/date-folder"
import { placeDeclined } from "../library/entries"
import { systemFolderIdOf, systemFolderOfType } from "../library/system-folders"
import { duplicatesPages } from "../pages/page-duplicate"
import { isMoveRefusal, placedEntry } from "../utils/placed-entry"
import { cardTitle, cardTogether, lackingPlugins, type MailAttachment, TOGETHER_MAX } from "./attachment"

// 運搬ファイルの形の番号（形を変えたら上げる。知らない番号は置かない）
const CARRY_FORM = 1

type CarriedPage = AnyPage & { kind?: "page" }
type CarriedOne = { kind: "page"; page: CarriedPage } | { kind: "binder"; binder: BinderEntry }
type CarriedMain = CarriedOne | { kind: "book"; book: Book }
interface CarryBody {
  assets: readonly string[] // 中の物が指すアセット（常駐が、受けるときに取る物を知るのに読む。peer_carry_file.go）
  form: typeof CARRY_FORM
  main: CarriedMain
  together: readonly CarriedOne[]
}

// 添えられない訳: 書庫に無い・送れないタイプのページを持つ・描くのに使うページか参照エントリの指す先が無い・指す画像を答えられない
type NotCarried = Exclude<Extract<CarryPacked, { ok: false }>["reason"], "too-large">
export type PackedForMail =
  | { needs: readonly string[] } // 行を足して呼び直す物の id
  | { refused: NotCarried }
  | { file: string; assets: readonly string[]; attachment: Omit<MailAttachment, "file" | "size" | "attachedAt"> }

const pagesOfBinder = (b: BinderEntry): readonly CarriedPage[] =>
  b.background ? [...b.lineup, b.background] : b.lineup
const pagesOfEntry = (e: LineupEntry): readonly CarriedPage[] =>
  e.kind === "reference" ? [] : e.kind === "binder" ? pagesOfBinder(e as BinderEntry) : [e as CarriedPage]
const pagesOf = (c: CarriedMain): readonly CarriedPage[] =>
  c.kind === "page" ? [c.page] : c.kind === "binder" ? pagesOfBinder(c.binder) : c.book.lineup.flatMap(pagesOfEntry)
const idOf = (c: CarriedMain): string => (c.kind === "page" ? c.page.id : c.kind === "binder" ? c.binder.id : c.book.id)
const titleOfCarried = (c: CarriedMain): string =>
  c.kind === "page" ? c.page.title : c.kind === "binder" ? c.binder.title : c.book.title

const typeOfCarried = (c: CarriedOne): string => (c.kind === "page" ? c.page.type : c.binder.pageType)

// 書庫 whole（要る物の行だけでよい）の物 entry を運搬ファイルの中身にした物。行が足りなければ needs（asked は、もう頼んだ id。頼んでも無い物は無いとする）
export function packedForMail(
  catalog: CoreCatalog,
  whole: Library,
  entry: string,
  asked: readonly string[],
): PackedForMail {
  const library = libraryWithoutHiddenOf(whole)
  const main = carriedIn(library, entry)
  if (!main) return asked.includes(entry) ? { refused: "no-entry" } : { needs: [entry] }
  // main に入っているページと、足した物。参照エントリの指す先（バインダごと）を先に足し、そのあと描くのに使うページを辿る
  const held = new Set([idOf(main), ...pagesOf(main).map(p => p.id)])
  if (main.kind === "book") for (const e of main.book.lineup) held.add(e.id)
  const together: CarriedOne[] = []
  const needs = new Set<string>()
  const add = (id: string): boolean => {
    if (held.has(id)) return true
    const found = carriedIn(library, id)
    if (!found || found.kind === "book") {
      if (asked.includes(id)) return false
      needs.add(id)
      return true
    }
    held.add(id)
    for (const p of pagesOf(found)) held.add(p.id)
    together.push(found)
    return true
  }
  if (main.kind === "book")
    for (const e of main.book.lineup) if (e.kind === "reference" && !add(e.of.id)) return { refused: "broken" }
  const waiting = [main, ...together]
  for (let at = 0; at < waiting.length; at++) {
    const before = together.length
    for (const page of pagesOf(waiting[at] as CarriedMain))
      for (const to of pagesDrawnOn(catalog, page as ItemPage)) if (!add(to)) return { refused: "broken" }
    waiting.push(...together.slice(before))
  }
  // 写せないタイプのページは、一緒に送る物の中にあっても送れない（受けた側も置かない。placedCarried）
  if ([main, ...together].some(c => pagesOf(c).some(p => !duplicatesPages(catalog, p.type)))) return { refused: "type" }
  if (needs.size > 0) return { needs: [...needs] }
  const assets = new Set<string>()
  for (const c of [main, ...together])
    for (const p of pagesOf(c)) {
      const got = pageAssets(catalog, p)
      if (!got.sure) return { refused: "unsure" }
      for (const id of got.ids) assets.add(id)
    }
  const body: CarryBody = { assets: [...assets].sort(), form: CARRY_FORM, main, together }
  const type = main.kind === "book" ? undefined : typeOfCarried(main)
  return {
    file: JSON.stringify(body),
    assets: body.assets,
    attachment: {
      kind: main.kind,
      title: cardTitle(titleOfCarried(main)),
      ...(type === undefined ? {} : { type }),
      pages: pagesOf(main).length,
      images: body.assets.length,
      ...(together.length > 0
        ? {
            together: cardTogether(together).map(c => ({
              type: typeOfCarried(c),
              title: cardTitle(titleOfCarried(c)),
            })),
            ...(together.length > TOGETHER_MAX ? { togetherCount: together.length } : {}),
          }
        : {}),
      uses: usesOf([main, ...together]),
    },
  }
}

// 書庫 library の見える所に在る物 id（ブック・バインダ・ページ。無い・中身を持っていなければ undefined）。ロックは外す
function carriedIn(library: Library, id: string): CarriedMain | undefined {
  if (!inSight(library.folders, id)) return undefined
  const folder = library.folders[id]
  if (folder?.folderRole === "book") {
    const book = bookOf(library, id)
    return book && unlockedMain({ kind: "book", book })
  }
  if (folder?.folderRole === "binder") {
    const binder = binderEntryOf(library.pages, folder)
    return binder && unlockedMain({ kind: "binder", binder })
  }
  const page = library.pages[id]
  return page && isHeld(page) ? unlockedMain({ kind: "page", page: page as CarriedPage }) : undefined
}

// ロックを外した物
function unlockedMain(c: CarriedMain): CarriedMain {
  if (c.kind === "page") return { kind: "page", page: unlocked(c.page) }
  if (c.kind === "binder") return { kind: "binder", binder: unlockedEntry(c.binder) as BinderEntry }
  const { locked: _, ...rest } = c.book as Book & { locked?: true }
  return { kind: "book", book: { ...rest, lineup: c.book.lineup.map(unlockedEntry) } }
}
// 隠した物が中にあるか
const hidesAny = (c: CarriedMain): boolean =>
  [
    c.kind === "book" ? c.book : c.kind === "binder" ? c.binder : c.page,
    ...(c.kind === "book" ? c.book.lineup : []),
    ...pagesOf(c),
  ].some(e => (e as { hidden?: unknown }).hidden !== undefined)

function unlocked(page: CarriedPage): CarriedPage {
  const { locked: _, ...rest } = page as CarriedPage & { locked?: true }
  return rest as CarriedPage
}
function unlockedEntry(e: LineupEntry): LineupEntry {
  if (e.kind === "reference") return e
  if (e.kind !== "binder") return unlocked(e as CarriedPage)
  const binder = e as BinderEntry
  return {
    ...binder,
    lineup: binder.lineup.map(unlocked),
    ...(binder.background ? { background: unlocked(binder.background) } : {}),
  }
}

type Raw = Readonly<Record<string, unknown>>
const isRaw = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v)

// 中の物 entries が使う定義（ページのタイプ・アイテム・設定の項目）の id → 書いた版
function usesOf(entries: readonly CarriedMain[]): Record<string, number> {
  const uses: Record<string, number> = {}
  const settings = (of: unknown) => {
    const values = (of as { settings?: unknown }).settings
    if (isRaw(values)) for (const id of Object.keys(values)) uses[id] ??= 1
  }
  const items = (list: unknown, versions: Raw) => {
    if (!Array.isArray(list)) return
    for (const i of list) {
      if (!isRaw(i)) continue
      if (typeof i.item === "string") uses[i.item] = Math.max(uses[i.item] ?? 1, versionOf(versions, i.item))
      items(i.shapes, versions)
    }
  }
  for (const c of entries) {
    if (c.kind === "book") {
      settings(c.book)
      for (const e of c.book.lineup) if (e.kind === "binder") settings(e)
    }
    if (c.kind === "binder") settings(c.binder)
    for (const p of pagesOf(c) as unknown as readonly Raw[]) {
      const versions = isRaw(p.defVersions) ? p.defVersions : {}
      if (typeof p.type === "string") uses[p.type] = Math.max(uses[p.type] ?? 1, versionOf(versions, p.type))
      settings(p)
      items(p.items, versions)
      items(p.slide, versions)
    }
  }
  return uses
}
const versionOf = (versions: Raw, id: string): number => {
  const v = versions[id]
  return typeof v === "number" ? v : 1
}

// 読んだ中身の外側の形（中のページは、版を合わせたあとに readLibrary で確かめる）
const ID = z.string().min(1)
const PAGE = z.looseObject({ id: ID, type: ID, title: z.string() })
const BINDER = z.looseObject({
  kind: z.literal("binder"),
  id: ID,
  title: z.string(),
  pageType: ID,
  lineup: z.array(PAGE),
  background: PAGE.optional(),
})
const REFERENCE = z.strictObject({
  kind: z.literal("reference"),
  id: ID,
  of: z.strictObject({ kind: z.enum(["page", "binder"]), id: ID }),
})
const ONE = [
  z.strictObject({ kind: z.literal("page"), page: PAGE }),
  z.strictObject({ kind: z.literal("binder"), binder: BINDER }),
] as const
const BODY = z.strictObject({
  assets: z.array(z.string()),
  form: z.literal(CARRY_FORM),
  main: z.union([
    ...ONE,
    z.strictObject({
      kind: z.literal("book"),
      book: z.looseObject({ id: ID, title: z.string(), lineup: z.array(z.union([REFERENCE, BINDER, PAGE])) }),
    }),
  ]),
  together: z.array(z.union(ONE)),
})

// 置けない訳の断りの種類（画面が、足りない物の名前を添えて知らせる）
export const CARRY_LACKS_PLUGIN = kit.name("carry-lacks-plugin")
export const CARRY_IS_NEWER = kit.name("carry-is-newer")
export const CARRY_UNREADABLE = kit.name("carry-unreadable")
const UNREADABLE: Declined = {
  declined: "what came with the mail does not fit the definitions of this host",
  kind: CARRY_UNREADABLE,
}

// 運搬ファイルの中身 text を、書庫 library の今日の日付フォルダ（決まった所に置くタイプは、そのシステムフォルダ）に置いた書庫と、置いた物（main の写し）。
// 中身が使う定義が足りない・古い・中身が今の定義で読めないなら断る（一部だけを置かない）
export function placedCarried(
  library: Library,
  text: string,
  ctx: ActionContext,
): { next: Library; entry: { kind: CarriedMain["kind"]; id: string } } | Declined {
  const body = parsedBody(text)
  if (!body) return UNREADABLE
  const uses = usesOf([body.main, ...body.together])
  if (Object.keys(uses).some(id => !splitId(id).owner)) return UNREADABLE // 持ち主のプラグインを言えない id
  const lacks = lackingPlugins(ctx.catalog, uses)
  if (lacks.missing.length > 0)
    return {
      declined: `what came needs plugins this host does not have on: ${lacks.missing.join(", ")}`,
      kind: CARRY_LACKS_PLUGIN,
    }
  if (lacks.older.length > 0)
    return { declined: `what came was made with newer versions of: ${lacks.older.join(", ")}`, kind: CARRY_IS_NEWER }
  // 送る側の決まり（送れないタイプと隠しページは入れない・ロックは外す）は、受けた物でも確かめ直す
  const main = unlockedMain(body.main)
  const together = body.together.map(c => unlockedMain(c) as CarriedOne)
  if ([main, ...together].some(c => hidesAny(c) || pagesOf(c).some(p => !duplicatesPages(ctx.catalog, p.type))))
    return UNREADABLE
  const ids = new Map([main, ...together].flatMap(c => ownIds(c).map(id => [id, ctx.newId()] as const)))
  const renamed = renaming(ctx.catalog, ids)
  // 一緒に届いた物を先に置く（main の参照エントリが指す）
  const made: CarriedMain[] = []
  for (const c of [...together, main]) {
    const one = renamed(c)
    if (!one) return UNREADABLE
    made.push(inOwnBinder(ctx.catalog, one, ctx.newId))
  }
  if (!readable(ctx.catalog, made)) return UNREADABLE
  let next = library
  for (const c of made) {
    const at = placeFor(next, ctx, c)
    if (!at) return { declined: "there is no folder to put it in" }
    const holder = at.library.folders[at.folder]
    if (holder?.folderRole !== "folder") return { declined: "there is no folder to put it in" }
    const titled = withTitle(c, freeTitle(titleOfCarried(c), titlesIn(at.library, holder, ctx.naming)))
    const rows = rowsOf(titled)
    const put = placedEntry(
      { pages: { ...at.library.pages, ...rows.pages }, folders: { ...at.library.folders, ...rows.folders } },
      { kind: titled.kind, id: idOf(titled) },
      at.folder,
    )
    if (isMoveRefusal(put)) return placeDeclined(put, idOf(titled), at.folder)
    next = put
  }
  const placed = made.at(-1) as CarriedMain
  return { next, entry: { kind: placed.kind, id: idOf(placed) } }
}

function parsedBody(text: string): CarryBody | undefined {
  try {
    const read = BODY.safeParse(JSON.parse(text))
    return read.success ? (read.data as unknown as CarryBody) : undefined
  } catch {
    return undefined
  }
}

// 中身の 1 つが持つ、振り直す id（ページ・バインダ・ブック・参照エントリ）
const ownIds = (c: CarriedMain): readonly string[] => [
  ...new Set([idOf(c), ...pagesOf(c).map(p => p.id), ...(c.kind === "book" ? c.book.lineup.map(e => e.id) : [])]),
]

// 中身の 1 つを、今の定義の版に直し、id を表 ids で替えた物（版を直せない・指し先が中身に無ければ undefined）
function renaming(catalog: CoreCatalog, ids: ReadonlyMap<string, string>) {
  const page = (p: CarriedPage): CarriedPage | undefined => {
    const read = matchVersions(catalog, p as unknown as Record<string, unknown>)
    if (read === NEWER || read === FAILED) return undefined
    const { id, ...content } = read.page as unknown as CarriedPage
    return { ...renamedRefs(catalog, content, ids), id: ids.get(id) ?? id } as CarriedPage
  }
  const binder = (b: BinderEntry): BinderEntry | undefined => {
    const lineup = b.lineup.map(page)
    const background = b.background && page(b.background)
    if (lineup.includes(undefined) || (b.background && !background)) return undefined
    const { background: _, ...rest } = b
    return {
      ...rest,
      id: ids.get(b.id) ?? b.id,
      lineup: lineup as AnyPage[],
      ...(background ? { background: background as AnyPage } : {}),
    }
  }
  const entry = (e: LineupEntry): LineupEntry | undefined => {
    if (e.kind === "binder") return binder(e as BinderEntry)
    if (e.kind !== "reference") return page(e as CarriedPage) as LineupEntry | undefined
    const to = ids.get(e.of.id)
    return to === undefined ? undefined : { ...e, id: ids.get(e.id) ?? e.id, of: { ...e.of, id: to } }
  }
  return (c: CarriedMain): CarriedMain | undefined => {
    if (c.kind === "page") {
      const now = page(c.page)
      return now && { kind: "page", page: now }
    }
    if (c.kind === "binder") {
      const now = binder(c.binder)
      return now && { kind: "binder", binder: now }
    }
    const lineup = c.book.lineup.map(entry)
    if (lineup.includes(undefined)) return undefined
    return { kind: "book", book: { ...c.book, id: ids.get(c.book.id) ?? c.book.id, lineup: lineup as LineupEntry[] } }
  }
}

// バインダにまとまるタイプのページ 1 枚は、ブックの外に単独で置けないので、そのページだけのバインダに入れる
function inOwnBinder(catalog: CoreCatalog, c: CarriedMain, newId: () => string): CarriedMain {
  if (c.kind !== "page" || catalog.pageTypes.get(c.page.type)?.grouping !== "binder") return c
  const { title, type } = c.page
  return { kind: "binder", binder: { kind: "binder", id: newId(), title, pageType: type, lineup: [c.page] } }
}

function withTitle(c: CarriedMain, title: string): CarriedMain {
  if (c.kind === "page") return { kind: "page", page: { ...c.page, title } }
  if (c.kind === "binder") return { kind: "binder", binder: { ...c.binder, title } }
  return { kind: "book", book: { ...c.book, title } }
}

// 中身の 1 つの、ページとフォルダの行
function rowsOf(c: CarriedMain): Library {
  const rows =
    c.kind === "book"
      ? recordsOf(c.book)
      : recordsOf({ id: "", title: "", lineup: [c.kind === "page" ? c.page : c.binder] as LineupEntry[] })
  const folders = rows.folders.filter(f => f.id !== "")
  return {
    pages: Object.fromEntries(rows.pages.map(p => [p.id, p])),
    folders: Object.fromEntries(folders.map(f => [f.id, f])),
  }
}

// 置く物 made の全部が、今の定義で欠けなく読めるか（置き場所から読むときと同じ確かめ）
function readable(catalog: CoreCatalog, made: readonly CarriedMain[]): boolean {
  const rows = made.map(rowsOf)
  const pages = rows.flatMap(r => Object.values(r.pages))
  const folders = rows.flatMap(r => Object.values(r.folders))
  const home = { folderRole: "home", id: HOME_ID, lineup: made.map(c => ({ kind: c.kind, id: idOf(c) })) }
  const read = readLibrary(catalog, pages, [home, ...folders])
  return (
    read.warnings.length === 0 &&
    read.partial.length === 0 &&
    pages.every(p => p.id in read.library.pages) &&
    folders.every(f => f.id in read.library.folders)
  )
}

// 中身の 1 つ c を置くフォルダ: そのタイプだけを置くシステムフォルダがあればそこ、無ければ今日の日付フォルダ（無ければ足す）
function placeFor(library: Library, ctx: ActionContext, c: CarriedMain): { library: Library; folder: string } | null {
  const type = c.kind === "page" ? c.page.type : c.kind === "binder" ? c.binder.pageType : undefined
  const mark = type === undefined ? undefined : systemFolderOfType(ctx.catalog, type)
  if (mark === undefined) return withDateFolder(library, ctx.today, ctx.newId())
  const folder = systemFolderIdOf(library.folders, mark)
  return folder === undefined ? null : { library, folder }
}
