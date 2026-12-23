// ページとフォルダの表: 状態と保存の単位。ページは 1 枚ずつ、フォルダは 1 つずつ持ち、フォルダが中身（エントリ）の id を順に持つ（ページは、自分の入っているフォルダを持たない）。
// フォルダは、書庫ホーム（folderRole が "home"）か、ゴミ箱（"trash"）か、読めない物のフォルダ（"unreadable"）か、バックヤード（"backyard"）か、フォルダ（"folder"）か、
// ブック（"book"。エントリはページとバインダと参照エントリ）か、バインダ（"binder"。1 つのタイプのページだけ）。
// 書庫ホーム・ゴミ箱・読めない物のフォルダ・バックヤードは書庫の一番上のフォルダで、どのフォルダにも入らない。そのほかのページとフォルダは、ちょうど 1 つのフォルダに入る。
// 参照エントリはほかの所のページかバインダを指すだけで、書庫のエントリでない（どのフォルダにも入らず、ブックの並びの中に持つ）。

import { z } from "zod"
import type { ItemPage } from "./placed"
import type { REMOVED } from "./records"
import type { AnyPage, Book, OutermostSettings, ReferenceEntry } from "./schema/book"
import { type Page, PageSchema } from "./schema/page"
import type { WarningCode } from "./warnings"

// フォルダが持つエントリ 1 つ: ページかバインダの id
export interface PageRef {
  kind: "page"
  id: string
}
interface BinderRef {
  kind: "binder"
  id: string
}
export type EntryRef = PageRef | BinderRef
export interface BookRef {
  kind: "book"
  id: string
}
interface FolderRef {
  kind: "folder"
  id: string
}
// 書庫ホーム・ゴミ箱・フォルダが持つエントリ 1 つ: ページ・バインダ・ブック・フォルダのどれかの id
export type AnyEntryRef = EntryRef | BookRef | FolderRef

// 書庫ホームの id（決まった値。書庫ホームは、この id のフォルダただ 1 つ）
export const HOME_ID = "library-home"
// ゴミ箱の id（決まった値。ゴミ箱は、この id のフォルダただ 1 つ）
export const TRASH_ID = "library-trash"
// ゴミ箱の並びのエントリ 1 つ: 入れた物の id と、入れた時刻 trashed と、元いたフォルダから上への id の列 from（近い順。戻す先を決めるのに使う）
export type TrashRef = AnyEntryRef & { trashed: string; from: readonly string[] }

// ブックのフォルダ: ブックのフィールド（名前・ロック・ブックが持つ設定の項目）と、エントリの id の並び
// ブックのフォルダの並びのエントリ 1 つ: ページかバインダの id か、参照エントリ（中身を持たないので、表に分けずに並びの中に持つ）
export type BookLineupRef = EntryRef | ReferenceEntry
export type BookFolder = Omit<Book, "lineup"> & { folderRole: "book"; lineup: readonly BookLineupRef[] }

// フォルダ folder の並びのうち、書庫のエントリ（ページ・バインダ・ブック・フォルダ）だけ（参照エントリは書庫の物でないので除く）
export const libraryReferencesOf = (folder: {
  lineup: readonly (AnyEntryRef | ReferenceEntry | TrashRef)[]
}): readonly AnyEntryRef[] =>
  folder.lineup.some(r => r.kind === "reference")
    ? folder.lineup.flatMap(r => (r.kind === "reference" ? [] : [r]))
    : (folder.lineup as readonly AnyEntryRef[])
// フォルダ f が持つ物の参照: 並びと、バインダならバインダ背景のページ（並びの外。行がどのフォルダに入るかは、どこでもこれで数える）
export const containedRefsOf = (f: Folder): readonly Folder["lineup"][number][] =>
  f.folderRole === "binder" && f.background ? [...f.lineup, f.background] : f.lineup
// 置き場所から読んだままのフォルダの行 row が持つ物（containedRefsOf の、形を確かめる前の写し）: 並び（並びでなければ空）と、在ればバインダ背景
export const rawContainedOf = (row: unknown): readonly unknown[] => {
  const r = row as { lineup?: unknown; background?: unknown } | null | undefined
  const lineup = Array.isArray(r?.lineup) ? (r.lineup as unknown[]) : []
  return r?.background === undefined ? lineup : [...lineup, r.background]
}
// バインダ: 名前と、入れるページのタイプと、ページの id の並びと、ステージエントリが持つ設定の項目
export interface BinderFolder {
  folderRole: "binder"
  id: string
  title: string
  pageType: string
  lineup: readonly PageRef[]
  background?: PageRef // バインダ背景のページ（並びの外。core/schema/book.ts の BinderEntry）
  settings?: OutermostSettings
}
// 書庫ホーム: 書庫の一番上のフォルダ。名前は持たない
export interface HomeFolder {
  folderRole: "home"
  id: typeof HOME_ID
  lineup: readonly AnyEntryRef[]
}
// フォルダ（ブックでもバインダでもない物）: 名前と、エントリの id の並び。システムフォルダ（core/def/system-folder.ts）は、名前の代わりに
// 印 systemFolder（システムフォルダの定義の id）を持つ（名前は定義から引く。core/entry-titles.ts の rowTitle）
export type PlainFolder = {
  folderRole: "folder"
  id: string
  lineup: readonly AnyEntryRef[]
} & ({ title: string; systemFolder?: never } | { systemFolder: string; title?: never })
// ゴミ箱: 書庫ホームと並ぶ、書庫の一番上のフォルダ。名前は持たない
export interface TrashFolder {
  folderRole: "trash"
  id: typeof TRASH_ID
  lineup: readonly TrashRef[]
}
// 読めない物のフォルダの id（決まった値。読めない物のフォルダは、この id のフォルダただ 1 つ）
export const UNREADABLE_ID = "library-unreadable"
// 読めない物が移った理由の warning の番号: 形が合わない W005・決まりを守らない W006（ブックとバインダ）、タイプが機能台帳に無い W027・タイプの形に合わない W028・
// タイプの決まりを守らない W029（ページとバインダ）・定義より新しい版の物を持つ W041（ページ）
export const MOVED_CODES = ["W005", "W006", "W027", "W028", "W029", "W041"] as const satisfies readonly WarningCode[]
export type MovedCode = (typeof MOVED_CODES)[number]
// 読めない物のフォルダの並びのエントリ 1 つ: 在った所の並びのエントリそのまま entry（ゴミ箱に居た物なら TrashRef のまま）と、在ったフォルダから上への id の列 from（近い順）と、
// 在った所で直前に並んでいた物の id after（先頭なら "none"）と、理由の番号 code と、機能台帳に無いタイプの id type（W027 で、行が文字列で持つときだけ）と、移した時刻 moved
export interface UnreadableRef {
  entry: AnyEntryRef | TrashRef | BackyardRef
  from: readonly string[]
  after: string
  code: MovedCode
  type?: string
  moved: string
}
// 在った所で先頭に並んでいた物の after
export const FIRST = "none"
// 読めない物のフォルダ: 書庫の一番上のフォルダ（どのフォルダにも入らず、物を入れる所にはならない）。名前は持たない。中の物どうしは、名前が重なってよい
export interface UnreadableFolder {
  folderRole: "unreadable"
  id: typeof UNREADABLE_ID
  lineup: readonly UnreadableRef[]
}
// 読めない物のフォルダの役か
export const isUnreadableRole = (role: unknown): role is "unreadable" => role === "unreadable"

// バックヤード: 書庫の一番上のフォルダで、書庫の画面にも AI の一覧にも出ない（読めない物のフォルダと違い、中の物は書庫に入る）。ブックだけを持つ。
// プラグインが定義（core/def/backyard.ts）で足し、行は印 backyard（その定義の id）を持つ。定義 1 つに行 1 つで、行の id は backyardIdOf で決まる。
// 並びのエントリは、どのレコードの物か workKey を持ち、同じ並びの中で workKey は重ならない
interface BackyardFolder {
  folderRole: "backyard"
  id: string
  backyard: string
  lineup: readonly BackyardRef[]
}
// バックヤードのブックが、どのレコードの物か: レコードの種類 subject と id（持ち主のプラグインが、ブックを名前でなくこれで引く）
export interface WorkKey {
  subject: string
  id: string
}
// バックヤードに直に在るブックの、バックヤードの印（定義の id）と、並びのエントリの workKey
export interface BackyardEntry {
  backyard: string
  workKey: WorkKey
}
// バックヤードの並びのエントリ 1 つ: ブックの id と、そのブックの workKey
export type BackyardRef = BookRef & { workKey: WorkKey }
// 2 つの workKey が同じか
// 作業のレコードの印 a と b が同じか（どちらも無いのも同じ）
export const sameWorkKey = (a: WorkKey | undefined, b: WorkKey | undefined): boolean =>
  a === undefined || b === undefined ? a === b : a.subject === b.subject && a.id === b.id
// 印 mark（バックヤードの定義の id）のバックヤードの行の id
export const backyardIdOf = (mark: string): string => `library-backyard-${mark}`

// 書庫ホームかゴミ箱かフォルダかバックヤード（ブックを組む値には入らず、表にだけ在る）
export type HomeOrFolder = HomeFolder | TrashFolder | PlainFolder | BackyardFolder
export type Folder = BookFolder | BinderFolder | HomeOrFolder

// 書庫の一番上のフォルダ（どのフォルダにも入らない）の役の表: 役ごとの、決まった id（その役の行はただ 1 つ。null の役は行がいくつも在りうる）と、
// open（ページ・バインダ・ブック・フォルダの 4 つとも持てるか）と library（中の物が書庫 Library に入るか）と shown（書庫の画面と AI に見せるか）。
// 一番上の役を見る所は、役の名前を並べずにこの表から引く（Go の internal/storage/library.go の topFolders と同じ表）
export const TOP_FOLDERS = {
  home: { id: HOME_ID, open: true, library: true, shown: true },
  trash: { id: TRASH_ID, open: true, library: true, shown: true },
  unreadable: { id: UNREADABLE_ID, open: false, library: false, shown: true },
  backyard: { id: null, open: false, library: true, shown: false },
} as const satisfies Readonly<Record<string, { id: string | null; open: boolean; library: boolean; shown: boolean }>>
export type TopRole = keyof typeof TOP_FOLDERS
const topRoles = Object.keys(TOP_FOLDERS) as TopRole[]
// 決まった id を持つ一番上のフォルダの id の全部（表の順）
export const TOP_IDS: readonly string[] = topRoles.flatMap(r => TOP_FOLDERS[r].id ?? [])
// フォルダの表 folders（id → 行）のうち、中の物が書庫に入る一番上のフォルダの id（表の順。書庫ホームが先。決まった id の無い役は、表の行の id の順）
export function libraryTopIdsIn(folders: ReadonlyMap<string, unknown> | Readonly<Record<string, unknown>>): string[] {
  const rows = folders instanceof Map ? [...folders.entries()] : Object.entries(folders)
  return topRoles
    .filter(r => TOP_FOLDERS[r].library)
    .flatMap(r => {
      const id = TOP_FOLDERS[r].id
      if (id !== null) return [id]
      return rows.flatMap(([at, row]) => (roleOfRow(row) === r ? [at] : [])).sort()
    })
}
// フォルダの行 row の役（folderRole。無ければ undefined）
const roleOfRow = (row: unknown): unknown =>
  typeof row === "object" && row !== null ? (row as { folderRole?: unknown }).folderRole : undefined

// 書庫の一番上のフォルダの役か
export const isTopRole = (role: unknown): role is TopRole =>
  typeof role === "string" && Object.hasOwn(TOP_FOLDERS, role)
// ページ・バインダ・ブック・フォルダの 4 つとも持てる役か: 4 つとも持てる一番上の役（書庫ホーム・ゴミ箱）とフォルダ（ブックにもバインダにもならない役）
export const isOpenRole = (role: unknown): role is Exclude<HomeOrFolder["folderRole"], "backyard"> =>
  (isTopRole(role) && TOP_FOLDERS[role].open) || role === "folder"
// ブックの役か: 一番上の役でも、4 つとも持てる役でも、バインダでもない（形の合わない役もブックとして読み、読めないブックになる）
export const isBookRole = (role: unknown): boolean => !isTopRole(role) && !isOpenRole(role) && role !== "binder"

const AnyEntryRefSchema = z.strictObject({ kind: z.enum(["page", "binder", "book", "folder"]), id: z.string().min(1) })
const TrashRefSchema = AnyEntryRefSchema.extend({ trashed: z.string().min(1), from: z.array(z.string().min(1)) })
const BackyardRefSchema = z.strictObject({
  kind: z.literal("book"),
  id: z.string().min(1),
  workKey: z.strictObject({ subject: z.string().min(1), id: z.string().min(1) }),
})
// 読めない物のフォルダの並びの要素の形
export const UnreadableRefSchema = z.strictObject({
  entry: z.union([TrashRefSchema, BackyardRefSchema, AnyEntryRefSchema]),
  from: z.array(z.string().min(1)),
  after: z.string().min(1),
  code: z.enum(MOVED_CODES),
  type: z.string().min(1).optional(),
  moved: z.string().min(1),
})
// 読めない物のフォルダの行の形
const UnreadableFolderSchema = z.strictObject({
  folderRole: z.literal("unreadable"),
  id: z.literal(UNREADABLE_ID),
  lineup: z.array(UnreadableRefSchema),
})
// 読めない物のフォルダの行が形に合わない（中の物を戻せず、上書きもしない）
export const BROKEN = "broken"
// 置き場所から読んだままのフォルダの行 folders のうちの、読めない物のフォルダ（行が無ければ、中に何も無い物。形に合わなければ BROKEN）
export function unreadableFolderOf(folders: readonly unknown[]): UnreadableFolder | typeof BROKEN {
  const row = folders.find(f => isUnreadableRole((f as { folderRole?: unknown } | null)?.folderRole))
  if (row === undefined) return { folderRole: "unreadable", id: UNREADABLE_ID, lineup: [] }
  const parsed = UnreadableFolderSchema.safeParse(row)
  return parsed.success ? (parsed.data as UnreadableFolder) : BROKEN
}
const HomeOrFolderSchema = z.union([
  z.strictObject({ folderRole: z.literal("home"), id: z.literal(HOME_ID), lineup: z.array(AnyEntryRefSchema) }),
  z.strictObject({ folderRole: z.literal("trash"), id: z.literal(TRASH_ID), lineup: z.array(TrashRefSchema) }),
  // フォルダは名前を持ち、システムフォルダは名前の代わりに印を持つ（両方は持たない）
  z.strictObject({
    folderRole: z.literal("folder"),
    id: z.string().min(1),
    title: z.string().min(1),
    lineup: z.array(AnyEntryRefSchema),
  }),
  z.strictObject({
    folderRole: z.literal("folder"),
    id: z.string().min(1),
    systemFolder: z.string().min(1),
    lineup: z.array(AnyEntryRefSchema),
  }),
  z
    .strictObject({
      folderRole: z.literal("backyard"),
      id: z.string().min(1),
      backyard: z.string().min(1),
      lineup: z.array(BackyardRefSchema),
    })
    .refine(f => f.id === backyardIdOf(f.backyard))
    .refine(f => f.lineup.every((r, i) => f.lineup.findIndex(o => sameWorkKey(o.workKey, r.workKey)) === i)),
])

// 書庫ホーム・ゴミ箱・フォルダ・バックヤードの行 row が、形に合うか
export const homeOrFolderHolds = (row: unknown): boolean => HomeOrFolderSchema.safeParse(row).success

// フォルダの行が書庫ホーム・ゴミ箱・フォルダ・バックヤードの役を名乗るか（形は確かめない）
export const namesHomeOrFolder = (row: unknown): boolean => {
  const role = roleOfRow(row)
  return isOpenRole(role) || role === "backyard"
}

// 置き場所から読んだままのフォルダ folders のうち、書庫ホーム・ゴミ箱・フォルダ（形に合う物だけ。合わない物は入らず、木の決まり treeHolds が破れて見える）
export function homeAndFoldersOf(folders: readonly unknown[]): HomeOrFolder[] {
  return folders.flatMap(f => (namesHomeOrFolder(f) ? homeOrFolderOf(f as object) : []))
}

// 行の値ごとに、形を確かめた答えを 1 回だけ作る（ホストのエンジンは変わらない行を同じ値のまま使い回し、書き込みのたびに全部のフォルダを確かめるため）
const homeOrFolderRead = new WeakMap<object, readonly HomeOrFolder[]>()
function homeOrFolderOf(row: object): readonly HomeOrFolder[] {
  const kept = homeOrFolderRead.get(row)
  if (kept) return kept
  const parsed = HomeOrFolderSchema.safeParse(row)
  const read = parsed.success ? [parsed.data as HomeOrFolder] : []
  homeOrFolderRead.set(row, read)
  return read
}

// バインダの行の形（ブックの中でも外でも同じ: 名前・入れるページのタイプ・ページの id の並び・設定の項目の値。
// 設定の項目の値の中身は、機能台帳から作る形〈CoreCatalog の outermostSettingsSchema〉で確かめる）
const BinderFolderSchema = z.strictObject({
  folderRole: z.literal("binder"),
  id: z.string().min(1),
  title: z.string().min(1),
  pageType: z.string().min(1),
  lineup: z.array(z.strictObject({ kind: z.literal("page"), id: z.string().min(1) })),
  background: z.strictObject({ kind: z.literal("page"), id: z.string().min(1) }).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
})

// 置き場所から読んだままのフォルダの行 row が、バインダの形に合えばそのバインダ（合わなければ undefined）
export function binderFolderOf(row: unknown): BinderFolder | undefined {
  if (typeof row !== "object" || row === null || (row as { folderRole?: unknown }).folderRole !== "binder")
    return undefined
  const parsed = BinderFolderSchema.safeParse(row)
  return parsed.success ? (parsed.data as BinderFolder) : undefined
}

// ブック books だけを直下に持つ書庫ホーム（ブックの並びから状態を作るときの、置き場所）
export const homeOver = (books: readonly { id: string }[]): HomeFolder => ({
  folderRole: "home",
  id: HOME_ID,
  lineup: books.map(b => ({ kind: "book", id: b.id })),
})

// ページの表の 1 行（今の機能台帳で読めるページ）。画面が中身を持っていないページは、ページメタだけの行（PageMetaRow）
export type PageRow = AnyPage | PageMetaRow
// ページメタ: ページの行のうち、どのタイプのページも持つ土台のフィールド（PageSchema）だけ
export type PageMeta = Page
// 中身を持っていないページの行（ページメタと、持っていない印 unheld）。在ること・名前・タイプ・ロック・紙は読めるが、中身は読めない
export type PageMetaRow = PageMeta & { readonly unheld: true }

// ページ row（ページの表の行か、ブックの並びのページ。無ければ undefined）が隠しページ（ページメタの hidden）か。隠しページかは、どこでもこれで見る
export const isHiddenPage = (row: { readonly hidden?: true } | undefined): boolean => row?.hidden === true

// 行 row の中身を持っているか
export const isHeld = (row: PageRow): row is AnyPage => !("unheld" in row)

// ページメタのフィールドの名前（常駐も、ページメタだけを窓に送るとき、ホストのエンジンからこれを読んで使う）
export const META_KEYS = Object.keys(PageSchema.shape) as (keyof PageMeta)[]
// ページ row のページメタ（中身と、持っていない印を落とした物。同じページには同じ値を返す）
const metaKept = new WeakMap<object, PageMeta>()
export function pageMetaOf(row: PageMeta): PageMeta {
  const kept = metaKept.get(row)
  if (kept) return kept
  const meta: Record<string, unknown> = {}
  for (const k of META_KEYS) if (row[k] !== undefined) meta[k] = row[k]
  metaKept.set(row, meta as PageMeta)
  return meta as PageMeta
}
// 行 row のページメタだけの行（中身を持っていない行に替える）
export function pageMetaRowOf(row: PageRow): PageMetaRow {
  return { ...pageMetaOf(row), unheld: true }
}
const PageMetaRowSchema = PageSchema.extend({ unheld: z.literal(true) })
// 置き場所から読んだままの行 raw が、中身を持っていない行を名乗るか（形は確かめない）
export const namesPageMetaRow = (raw: unknown): boolean =>
  typeof raw === "object" && raw !== null && (raw as { unheld?: unknown }).unheld === true
// 置き場所から読んだままの行 raw を、中身を持っていない行の形で読んだ物（形に合わないか、タイプが types に無ければ undefined）
export function pageMetaRowRead(types: { has(type: string): boolean }, raw: unknown): PageMetaRow | undefined {
  const parsed = PageMetaRowSchema.safeParse(raw)
  return parsed.success && types.has(parsed.data.type) ? (parsed.data as PageMetaRow) : undefined
}
export type Pages = Readonly<Record<string, PageRow>>
export type Folders = Readonly<Record<string, Folder>>

// ページの表 pages の、id のページ（ブックの中でも外でも。読めないページ・表に無い id・中身を持っていないページは undefined）
export function pageIn(pages: Pages, id: string): ItemPage | undefined {
  const row = pages[id]
  return row?.kind === "page" && isHeld(row) ? row : undefined
}

// ページの表とフォルダの表
export interface Library {
  pages: Pages
  folders: Folders
}

// 1 回のアクションが変えたページとフォルダ（id → 新しい値。無くなった物は removed）
export interface TableChanges {
  pages: Readonly<Record<string, PageRow | typeof REMOVED>>
  folders: Readonly<Record<string, Folder | typeof REMOVED>>
}
export const NO_CHANGES: TableChanges = { pages: {}, folders: {} }
