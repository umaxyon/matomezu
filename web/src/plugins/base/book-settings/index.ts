// ページの設定の項目と、ステージエントリ（ブック・ブックの外のバインダ・ブックの外のページ 1 枚）が持つ設定の項目。
// 項目のコンポーネントの並び（useSettingControls。SettingControls.tsx）と、ブックの名前と設定の項目を変えるアクション book-update も、このフォルダに置く
// ページの項目: ページのタイプが設定の定義（core/def/setting.ts。holder が "page"）を id で選び、機能台帳がページの形に settings のフィールド（項目の id → 値）を足す。
// ステージエントリが持つ項目: holder が "outermost" の設定の定義で、タイプに依らず、どのステージエントリも持てる。ブックかバインダの中へ入った物は持たない。
// 変える base のアクション（page-update・pages-update・book-update・print-preview-update）は、名前などの共通の項目に加えて、項目を settings（項目の id → 値）として受け付ける。書いた項目だけを変え、null は項目を消す（既定に戻す）。
// 変えたあとはページを整える（settleBook）。値は、値があればその値、無ければ定義の既定（settingValue）。ページの項目がステージエントリの値を引き継ぐことは無い。
// AI には、タイプごとの項目をページのタイプの全文で見せる（settingsPatchOf。engine/ai-catalog.ts）。アクションの引数の id の入る所は、全部のタイプの形で辿る（settingsIdShape）

import { z } from "zod"
import { pagesOf, putPage, RESET_SETTING, withSettings } from "../../../core/book"
import { type CatalogCheckDef, type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import {
  type DefaultedSettingDef,
  type HeldSettingDef,
  NOT_SET,
  type OutermostSettingDef,
  type PageSettingDef,
  type SettingDef,
  type SettingHolder,
} from "../../../core/def/setting"
import { fail, problem } from "../../../core/errors"
import type { ItemPage } from "../../../core/placed"
import type { Book, Page, StageLineup } from "../../../core/schema/book"
import { settingSchema } from "../../../core/settings"
import { kit } from "../kit"
import { settleEdges } from "../place/edge"
import { tidyConnectors } from "../place/placed"
import { BASE_ID } from "../utils/plugin-id"

// アクションの引数の settings（AI や常駐とのやり取りは JSON なので、消す項目を null で書く）を、withSettings の patch にする（null を RESET_SETTING に）
export const settingsFromArgs = (settings: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
  Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, v === null ? RESET_SETTING : v]))

// withSettings の patch を、アクションの引数の settings にする（RESET_SETTING を null に。settingsFromArgs の逆）
export const settingsToArgs = (patch: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
  Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === RESET_SETTING ? null : v]))

// 設定の項目の組: print-preview は printPreview を書いた項目（アクション print-preview-update が変え、印刷プレビューの右サイドパネルに出す）、
// general はそのほか（page-update・pages-update・book-update が受け、基本設定のダイアログに並べる）
export type SettingGroup = "general" | "print-preview"

const groupOf = (def: SettingDef): SettingGroup => (def.printPreview ? "print-preview" : "general")

declare module "../../../core/catalog" {
  interface SettingExtras {
    print?: true // 印刷の項目（ページが持つ項目だけが書く）。どのプラグインの項目でも、基本設定のダイアログの「印刷」の行に並べる
  }
  interface PageTypeExtras {
    // タイプの設定のダイアログで、名前を替える行と、1 行に並べる項目（書かない項目は、項目の名前で 1 行に 1 つ）
    typeSettingLines?: readonly TypeSettingLine[]
  }
}

// タイプの設定のダイアログの 1 行: label は行の名前（タイプのプラグインのメッセージ）、settings は並べる項目の id（書いた順）。
// 2 つ目からの項目は小さな名前を添える（label を書けばそれ、書かなければ項目の名前）
interface TypeSettingLine {
  label: string
  settings: readonly (string | { id: string; label: string })[]
}

// 並べる行: label は行の名前のメッセージ（NO_LINE_LABEL なら 1 つめの項目の名前）、items は項目とその小さな名前のメッセージ（NO_LINE_LABEL なら項目の名前）
export const NO_LINE_LABEL = "none"
export interface SettingLineOf {
  label: string
  items: { def: PageSettingDef; label: string }[]
}

// タイプ type のタイプの設定のダイアログに並べる行（タイプの settings の順。まとめた行は、その中で settings に最初に出る項目の所に置く）
export function typeSettingLinesOf(catalog: CoreCatalog, type: string): SettingLineOf[] {
  const defs = pageSettingDefsIn(catalog, type, "type")
  const declared = pageType(catalog, type).typeSettingLines ?? []
  const lineOfId = new Map<string, TypeSettingLine>()
  for (const line of declared) for (const s of line.settings) lineOfId.set(typeof s === "string" ? s : s.id, line)
  const placed = new Set<TypeSettingLine>()
  const lines: SettingLineOf[] = []
  for (const def of defs) {
    const line = lineOfId.get(def.id)
    if (!line) {
      lines.push({ label: NO_LINE_LABEL, items: [{ def, label: NO_LINE_LABEL }] })
      continue
    }
    if (placed.has(line)) continue
    placed.add(line)
    const items = line.settings.flatMap(s => {
      const id = typeof s === "string" ? s : s.id
      const found = defs.find(d => d.id === id)
      return found ? [{ def: found, label: typeof s === "string" ? NO_LINE_LABEL : s.label }] : []
    })
    lines.push({ label: line.label, items })
  }
  return lines
}

// typeSettingLines の項目は、そのタイプが選んだタイプの設定のダイアログの項目で、2 つの行に出ず、行は空でない（台帳アセンブルのときの確かめ）
export const TYPE_SETTING_LINES_CHECK: CatalogCheckDef = catalog =>
  [...catalog.pageTypes.values()].flatMap(type => {
    const own = new Set(pageSettingDefsIn(catalog, type.id, "type").map(d => d.id))
    const seen = new Set<string>()
    return (type.typeSettingLines ?? []).flatMap(line => {
      if (line.settings.length === 0) return [problem("E161", { type: type.id, id: line.label })]
      return line.settings.flatMap(s => {
        const id = typeof s === "string" ? s : s.id
        const bad = !own.has(id) || seen.has(id)
        seen.add(id)
        return bad ? [problem("E161", { type: type.id, id })] : []
      })
    })
  })

// print はページが持つ設定の項目だけが書き、printPreview と一緒には書かない（台帳アセンブルのときの確かめ）
export const PRINT_SETTING_CHECK: CatalogCheckDef = catalog =>
  [...catalog.settings.values(), ...catalog.userSettings.values()]
    .filter(d => d.print && (d.holder !== "page" || d.printPreview))
    .map(d => problem("E160", { id: d.id }))

// ページの設定の項目を並べるダイアログ: basic は基本設定のダイアログ（base が定義した項目と、印刷の項目）、type はタイプの設定のダイアログ（タイプやアイテムのプラグインが定義した項目）
export type PageSettingPlace = "basic" | "type"

const pageSettingPlace = (def: SettingDef): PageSettingPlace =>
  def.print || def.id.startsWith(`${BASE_ID}:`) ? "basic" : "type"

// タイプ type が選んだページの設定の定義のうち、ダイアログ place に並べる物（選んだ順）
export const pageSettingDefsIn = (catalog: CoreCatalog, type: string, place: PageSettingPlace): PageSettingDef[] =>
  settingDefs(catalog, type).filter(d => pageSettingPlace(d) === place)

// タイプ type が選んだ、ページの設定の定義（選んだ順）
export function settingDefs(catalog: CoreCatalog, type: string): PageSettingDef[] {
  return (pageType(catalog, type).settings ?? []).map(
    id => (catalog.settings.get(id) ?? fail("E113", { id })) as PageSettingDef,
  )
}

// ステージエントリが持つ設定の定義のうち、組 group の物（表の順）
export function outermostSettingDefs(catalog: CoreCatalog, group: SettingGroup = "general"): OutermostSettingDef[] {
  return [...catalog.settings.values()].filter(
    (d): d is OutermostSettingDef => d.holder === "outermost" && groupOf(d) === group,
  )
}

// 項目 defs を、変えるときに渡す形にする（どれも書かなくてよく、null は消す。項目の id で渡す。値の形は、持つ所 owner の項目として機能台帳から組み立てた形か schema）
function settingsPatch(
  catalog: CoreCatalog,
  owner: { pageType: string } | "outermost",
  defs: readonly SettingDef[],
): z.ZodObject {
  return z.strictObject(
    Object.fromEntries(defs.map(d => [d.id, settingSchema(catalog, d, owner).nullable().optional()])),
  )
}

// ページかステージエントリの settings のフィールド（無ければ空）
export const ownSettings = (target: object | null): Readonly<Record<string, unknown>> =>
  (target as { settings?: Record<string, unknown> } | null)?.settings ?? {}

// タイプ type のページの設定の項目を変えるときに渡す形（項目を選んでいなければ null）
export function settingsPatchOf(catalog: CoreCatalog, type: string): z.ZodObject | null {
  const defs = settingDefs(catalog, type)
  return defs.length > 0 ? settingsPatch(catalog, { pageType: type }, defs) : null
}

// タイプ type のページに渡した設定の項目 settings を、形で確かめた値（合わない・選んでいない項目があれば、どの項目かを添えた断り）
export function parsedPageSettings(
  catalog: CoreCatalog,
  type: string,
  settings: unknown,
): { values: Readonly<Record<string, unknown>> } | Declined {
  const patch = settingsPatchOf(catalog, type)
  if (!patch) return { declined: `settings: ${type} pages have no settings` }
  const parsed = patch.safeParse(settings)
  if (parsed.success) return { values: parsed.data }
  const refused = settingsDeclined(
    parsed.error.issues,
    key => `settings.${key} is not a setting of ${type} pages`,
    "settings.",
  )
  // 形を読む先を添える（AI がタイプの全文を読まずに送ったときも、次は読んでから送れる）
  return { ...refused, declined: `${refused.declined} (settings of the page type: read with actions ids [${type}])` }
}

// ステージエントリが持つ設定の項目（組 group の物）を変えるときに渡す形（項目が無ければ null）
export function outermostSettingsPatch(catalog: CoreCatalog, group: SettingGroup = "general"): z.ZodObject | null {
  const defs = outermostSettingDefs(catalog, group)
  return defs.length > 0 ? settingsPatch(catalog, "outermost", defs) : null
}

// アクションの引数の settings の id の入る所を辿る形: 項目を選んだタイプごとの形のどれか（AI には見せない）
export function settingsIdShape(catalog: CoreCatalog): z.ZodType {
  const each = [...catalog.pageTypes.values()].flatMap(t => {
    const patch = settingsPatchOf(catalog, t.id)
    return patch ? [patch] : []
  })
  const [first, ...rest] = each
  return first ? (rest.length ? z.union([first, ...rest]) : first) : z.strictObject({})
}

// ページの設定の項目 def の値を、項目の値の形で読む関数（既定を持つ項目は必ず値があり、持たない項目は値が無ければ NOT_SET）
export interface SettingReader {
  <S extends z.ZodType>(def: DefaultedSettingDef<S> & { holder: "page" }): z.output<S>
  <S extends z.ZodType>(def: PageSettingDef<S>): z.output<S> | typeof NOT_SET
}

// 設定の項目を持つ所が無いときの値（settingValue の holder。定義の既定を読む）
export const NO_HOLDER = "none"

// 設定の項目 def の値: 持つ所 holder（ページかステージエントリ。def の holder に合う物）の値、無ければ定義の既定（holder が NO_HOLDER なら既定。既定も無ければ NOT_SET）。
// 持つ所の値は、読み込むときとアクションのあとに機能台帳のブックの形（項目の schema）で確かめてあるので、ここでは確かめ直さない
// （利用者の設定は確かめずに残すので、読むときに確かめる。core/settings.ts の userSetting）
export function settingValue<S extends z.ZodType>(
  catalog: CoreCatalog,
  holder: object | typeof NO_HOLDER,
  def: DefaultedSettingDef<S> & { holder: SettingHolder },
): z.output<S>
export function settingValue<S extends z.ZodType>(
  catalog: CoreCatalog,
  holder: object | typeof NO_HOLDER,
  def: PageSettingDef<S> | OutermostSettingDef<S>,
): z.output<S> | typeof NOT_SET
export function settingValue(catalog: CoreCatalog, holder: object | typeof NO_HOLDER, def: HeldSettingDef): unknown {
  const known = catalog.settings.get(def.id) ?? fail("E113", { id: def.id })
  return (holder === NO_HOLDER ? undefined : ownSettings(holder)[known.id]) ?? known.default ?? NOT_SET
}

// ページ page で効いている設定の値を読む関数
export function settingsAt(catalog: CoreCatalog, page: object | null): SettingReader {
  function read<S extends z.ZodType>(def: DefaultedSettingDef<S> & { holder: "page" }): z.output<S>
  function read<S extends z.ZodType>(def: PageSettingDef<S>): z.output<S> | typeof NOT_SET
  function read(def: PageSettingDef): unknown {
    return settingValue(catalog, page ?? NO_HOLDER, def)
  }
  return read
}

// 形の置かれたページの事情: ページのタイプと、そのページで効いている設定の値
export interface PageContext {
  type: string
  setting: SettingReader
}

// ページ page の事情（ページのタイプと、そのページで効いている設定の値）。タイプや設定によって変わるつなぎ口などを決めるのに渡す
export const pageContext = (catalog: CoreCatalog, page: Pick<Page, "type">): PageContext => ({
  type: page.type,
  setting: settingsAt(catalog, page),
})

// 形か設定が変わったあとのページ: つなぐものの定義の整えを全部かける（place/placed.ts の tidyConnectors。そのページで効いている設定の値で）
export const tidyPage = <P extends ItemPage>(catalog: CoreCatalog, page: P): P =>
  tidyConnectors(catalog, settleEdges(catalog, page), settingsAt(catalog, page))

// 設定を変えたあとのブック: どのページも整える（tidyPage）。変わったページは putPage で替える
export function settleBook<B extends StageLineup>(catalog: CoreCatalog, book: B): B {
  let next = book
  for (const page of pagesOf(book)) {
    const tidy = tidyPage(catalog, page)
    if (tidy !== page) next = putPage(next, tidy)
  }
  return next
}

const ARGS = z.strictObject({
  title: z.string().trim().min(1).optional(),
  settings: z.record(z.string(), z.unknown()).optional(), // ブックが持つ設定の項目（印刷プレビューの組を除く。形は機能台帳で決まるので AI には describeArgs で見せる）
})

// ステージエントリ holder に、ステージエントリが持つ設定の項目 settings（組 group の項目だけ。null は消す）を当てた物（book-update と print-preview-update が使う）。
// 組に無い項目や形に合わない値があれば、どの項目かを添えて断る
export function withOutermostSettings<T extends object>(
  catalog: CoreCatalog,
  holder: T,
  settings: unknown,
  group: SettingGroup = "general",
): T | Declined {
  const parsed = (outermostSettingsPatch(catalog, group) ?? z.strictObject({})).safeParse(settings)
  if (parsed.success) return withSettings<T>(holder, settingsFromArgs(parsed.data))
  return settingsDeclined(
    parsed.error.issues,
    key => `${key} is not a setting this action changes${elsewhere(catalog, key, group)}`,
  )
}

// 設定の項目の形に合わなかった所 issues の、AI への断り。知らない項目の文は unknown が作り、ほかは位置（前に at を付ける）と zod の文
function settingsDeclined(issues: readonly z.core.$ZodIssue[], unknown: (key: string) => string, at = ""): Declined {
  const reasons = issues.map(issue =>
    issue.code === "unrecognized_keys"
      ? issue.keys.map(unknown).join("; ")
      : `${at}${issue.path.map(String).join(".")}: ${issue.message}`,
  )
  return { declined: reasons.join("; ") }
}

// 項目 id が、組 group でない、ステージエントリが持つ設定の項目なら、どちらの組かの添え書き
function elsewhere(catalog: CoreCatalog, id: string, group: SettingGroup): string {
  const def = catalog.settings.get(id)
  if (def?.holder !== "outermost" || groupOf(def) === group) return ""
  return def.printPreview ? " (it is a print preview setting)" : " (it is not a print preview setting)"
}

// 渡した項目だけを変える。名前は前後の空白を除いて 1 字以上（空にはできない）。
// settings はブックが持つ設定の項目だけ（形に合わない・印刷プレビューの設定の項目（printPreview）なら、どの項目かを添えて断る。印刷プレビューの設定は print-preview-update が変える。null は消す）
export const BOOK_UPDATE = kit.defineAction({
  id: "book-update",
  attach: { books: true },
  aiDescription:
    "Change a book: title (not empty) and settings, the ones a book holds, keyed by the setting's id. Only what is given changes; null removes a setting (back to its default). The look of pages (theme, paper color and so on) belongs to each page: change it with page-update, or for many pages at once with pages-update. The print preview settings are changed by @matomezu/base:print-preview-update, not here (refused).",
  title: "Change book",
  target: "book",
  permissionScope: "book",
  args: ARGS,
  describeArgs: catalog =>
    ARGS.extend({ settings: (outermostSettingsPatch(catalog) ?? z.strictObject({})).optional() }),
  run: (book, args, ctx) => {
    const next: Book = args.title === undefined ? book : { ...book, title: args.title }
    if (args.settings === undefined) return { next, result: null }
    const settled = withOutermostSettings(ctx.catalog, next, args.settings)
    return "declined" in settled ? settled : { next: settled, result: null }
  },
})
