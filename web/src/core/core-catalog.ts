// core 台帳: 定義の表のうち core が持つ物（core/catalog.ts の PARTS で catalog が core の物。ページのタイプ・アイテム・アクション・設定の項目・スクリーン・テーマ・紙など）。定義の組（CoreCatalogParts）から buildCoreCatalog で作り、作った後は変えない。
// 表どうしの参照（ページのタイプが使うアイテムなど）が実在するかは checkCoreCatalog（core-catalog-check.ts）が確かめ、食い違いがあれば作らない。
// ブックのデータの形は、ページのタイプが自分で持つフィールドに、タイプが選んだものから組み立てたフィールド（ページと、そこに置けるアイテム・設定の項目）を足して作る（buildBookSchemas）

import { z } from "zod"
import { type CorePart, type ItemId, type ItemTable, type PartDefTable, partsOf, type ToolId } from "./catalog"
import { allLanguages, allMessages, byId, checkCoreCatalog, coreWarnings, mergeMessages } from "./core-catalog-check"
import type { ActionDef } from "./def/action"
import type { AnnotationDef } from "./def/annotation"
import type { BackyardDef } from "./def/backyard"
import type { ControlCenterDef } from "./def/control-center"
import type { EnumDef, EnumValueDef } from "./def/enum"
import type { ItemDef } from "./def/item"
import type { MailDef } from "./def/mail"
import { type ItemPick, type PageTypeDef, slideScaledOf } from "./def/page-type"
import type { PaperDef } from "./def/paper"
import type { PermissionDef } from "./def/permission"
import type { PresentationDef } from "./def/presentation"
import type { ScreenArrangementDef } from "./def/screen-arrangement"
import type { ScreenDef } from "./def/screen-def"
import type { HeldSettingDef, SettingDef, SettingRole, UserSettingDef } from "./def/setting"
import type { SkinDef } from "./def/skin"
import type { SubjectDef } from "./def/subject"
import type { SystemFolderDef } from "./def/system-folder"
import type { TextColorDef } from "./def/text-color"
import type { ThemeDef, TokenDef } from "./def/theme"
import { EVERY_TOOL_SET, type ToolDef, type ToolSetDef } from "./def/tool"
import { fail, matomezuError, type Problem, problem } from "./errors"
import { langTagsOf, type Messages } from "./i18n/i18n"
import type { Lang, LanguagePackDef, MessageSetDef } from "./i18n/messages"
import { idRef } from "./id-ref"
import { type MediatedCatalog, type MediatedParts, mediatedCatalogOf } from "./mediator/assemble"
import { splitId } from "./names"
import { placedSchema, shapeSchema, slideShapeSchema } from "./placed"
import { PageSchema } from "./schema/page"
import type { Warning } from "./warnings"

export type { ItemId, PageTypeId } from "./catalog"
export type { IrreversibleTypeDef } from "./mediator/assemble"

// アイテムの、置いたものが持つ項目の型
export type ItemProps<K extends ItemId> = z.infer<ItemTable[K]["props"]>

// core 台帳の定義の種類の、定義の型（スキンは matomezu 外観枠の色や形で、利用者の設定で選ぶ）
declare module "./catalog" {
  interface PartDefTable {
    pageTypes: PageTypeDef<ItemPick> // プラグインが書く定義（ケイパビリティの印も書ける）。組み上がった機能台帳では PageTypeDef（id の並び）
    controlCenters: ControlCenterDef
    items: ItemDef
    actions: ActionDef
    settings: HeldSettingDef
    userSettings: UserSettingDef
    presentations: PresentationDef
    themes: ThemeDef
    papers: PaperDef
    textColors: TextColorDef
    skins: SkinDef
    tools: ToolDef
    toolSets: ToolSetDef
    permissions: PermissionDef
    annotations: AnnotationDef
    systemFolders: SystemFolderDef
    backyards: BackyardDef
    mails: MailDef
    subjects: SubjectDef
    screens: ScreenDef
    screenArrangements: ScreenArrangementDef
    enums: EnumDef
    enumValues: EnumValueDef
  }
}

// プラグインが渡す定義の組: core 台帳の種類ごとの定義の並びと、文言・言語
export type CoreCatalogInput = { readonly [K in CorePart]: readonly PartDefTable[K][] } & {
  messages: readonly MessageSetDef[] // 土台の文言（CORE_MESSAGES）は、いつも表に入る
  languages: readonly LanguagePackDef[] // 土台の言語（LANGUAGES: 英語と日本語）は、いつも表に入る
  tokens: readonly TokenDef[] // プラグインが持つテーマキー（そのプラグインのいくつものアイテムやタイプが共に使う）
} & MediatedParts // プラグインをまたぐ決まりの並び（core/mediator）

// 表を作るもとの、定義の組: 渡された組の、ページのタイプのケイパビリティの印を id の並びに広げた物
export type CoreCatalogParts = Omit<CoreCatalogInput, "pageTypes"> & { readonly pageTypes: readonly PageTypeDef[] }

// 作った表。種類ごとに id で引く。pageSchemas は、ページのタイプごとに組み立てたページのデータの形。bookSchema は、ブックのデータの形（並びのページは、タイプごとの形のどれか）
export type CoreCatalog = { readonly [K in Exclude<CorePart, "pageTypes">]: ReadonlyMap<string, PartDefTable[K]> } & {
  pageTypes: ReadonlyMap<string, PageTypeDef> // ケイパビリティの印を広げたタイプ
  parts: CoreCatalogParts
  pageSchemas: ReadonlyMap<string, z.ZodObject> // ブックかバインダの中のページの形（タイプの id → 形）
  outermostPageSchemas: ReadonlyMap<string, z.ZodObject> // ブックの外のページ 1 枚の形（ステージエントリが持つ設定の項目の値も受ける）
  messageSets: ReadonlyMap<string, MessageSetDef> // 文言の組（土台の組を含む）
  ownTools: ReadonlyMap<string, number> // 道具の組の id → 組が自分で並べた道具の数（並びの残りは joins で入った道具）
  languagePacks: ReadonlyMap<string, LanguagePackDef> // 言語パック（土台の言語を含む）
  messages: Messages // 文言の組と言語パックを重ねた、文言の鍵 → 言語ごとの訳
  languages: ReadonlyMap<Lang, string> // インスタンスで選べる言語 → 名前（土台の言語が先、あとはパックの順）
  langTags: ReadonlyMap<string, Lang> // 言語タグ（小文字にした物）→ それを受け持つ言語（core/i18n/i18n.ts の langTagsOf。detectLang が引く）
  screenFonts: ReadonlyMap<Lang, readonly string[]> // 言語 → matomezu 外観枠でスキンの字体より前に置く字体（パックが書いた言語だけ）
  bookSchema: z.ZodType
  outermostSettingsSchema: z.ZodType // ステージエントリが持つ設定の項目の値（settings のフィールドの中身）の形
  innerBinderSettingsSchema: z.ZodType // ブックの中のバインダの settings のフィールドの中身の形（機能台帳に在る項目の値は持てない）
  warnings: readonly Warning[] // 台帳アセンブルで見つけた、止めるほどではない間違い（core/warnings.ts）
  tokens: ReadonlyMap<string, TokenDef> // プラグインが持つテーマキー（アイテムとページのタイプのテーマキーは、その定義の tokens）
  roles: ReadonlyMap<SettingRole, SettingDef> // role → その role を持つ利用者の設定の項目（土台は role で引く）
  builtinPlugins: ReadonlySet<string>
  disabledPlugins: ReadonlySet<string> // 無効のプラグイン（名乗りと文言だけで組んだ追加プラグイン）の id
} & MediatedCatalog // プラグインをまたぐ決まりの表（core/mediator）

// id の持ち主が無効のプラグインか。データに残った無効のプラグインの物は、機能台帳に無くても warning にしない（外した・入れていないプラグインの物はする）
export function ofDisabledPlugin(catalog: CoreCatalog, id: string): boolean {
  const { owner } = splitId(id)
  return owner !== null && catalog.disabledPlugins.has(owner)
}

// 台帳アセンブルのときの確かめ: 作った機能台帳を受けて、問題（error の番号は E の表）と warning（W の表）を返す。ビルトインプラグインだけが持てる
// （プラグインの checks。ビルトインプラグインが拡張ポイントに書き足したフィールドを確かめる）。問題が 1 つでもあれば台帳アセンブルを止め、warning は store 台帳に残す
export type CatalogCheckDef = (catalog: CoreCatalog) => readonly (Problem | Warning)[]

// 食い違いがあれば、直す所が分かる文を並べて error にする
// disabledPlugins は、無効のプラグインの id（部品は parts に入っていない）
export function buildCoreCatalog(
  given: CoreCatalogInput,
  disabledPlugins: ReadonlySet<string> = new Set(),
  builtinPlugins: ReadonlySet<string> = new Set(),
): CoreCatalog {
  const picked = withPickedItems(given)
  const parts = withJoinedTools(picked.parts)
  const ownTools = new Map(given.toolSets.map(set => [set.id, set.tools.length]))
  const messages = mergeMessages(parts)
  const problems = [...picked.problems, ...checkCoreCatalog(parts, messages)]
  if (problems.length > 0) throw matomezuError(problem("E016", { count: problems.length }), problems)
  const slideShapes: SlideShapes = new Map()
  const pageSchemas = new Map(parts.pageTypes.map(t => [t.id, buildPageSchema(parts, t, slideShapes)]))
  if (pageSchemas.size === 0) return fail("E015")
  // 種類ごとの表（Object.fromEntries はフィールドの型を残さないので、種類ごとの定義の型を言い張る）
  const tables = Object.fromEntries(partsOf("core").map(k => [k, byId<{ id: string }>(parts[k])])) as unknown as Pick<
    CoreCatalog,
    CorePart
  >
  return {
    ...tables,
    parts,
    pageSchemas,
    outermostPageSchemas: new Map(
      parts.pageTypes.flatMap(t => {
        const inner = pageSchemas.get(t.id)
        return inner
          ? [[t.id, inner.extend(settingsField(parts, [...(t.settings ?? []), ...outermostIds(parts)]))]]
          : []
      }),
    ),
    messageSets: byId(allMessages(parts)),
    ownTools,
    languagePacks: byId(allLanguages(parts)),
    messages,
    languages: new Map(allLanguages(parts).map(p => [p.lang, p.name])),
    langTags: langTagsOf(allLanguages(parts)).tags,
    screenFonts: new Map(allLanguages(parts).flatMap(p => (p.screenFonts?.length ? [[p.lang, p.screenFonts]] : []))),
    bookSchema: buildBookSchema(parts, pageSchemas),
    outermostSettingsSchema: outermostSettingsField(parts).settings as z.ZodType,
    innerBinderSettingsSchema: settingsField(parts, []).settings as z.ZodType,
    warnings: coreWarnings(parts),
    tokens: byId(parts.tokens),
    ...mediatedCatalogOf(parts),
    roles: new Map(parts.userSettings.flatMap(d => (d.role ? [[d.role, d] as const] : []))),
    builtinPlugins,
    disabledPlugins,
  }
}

// ページのタイプの items.allowed・slide.allowed・slide.scaled のケイパビリティの印を、その場所で、そのケイパビリティを持つアイテムの id に広げた定義の組
// （機能台帳の並びの順: ビルトインプラグイン、追加プラグインは取り込んだ順。並びに在る物は二度入れない）。印が選ぶのは形だけで、形でない物を選べば E069
function withPickedItems(given: CoreCatalogInput): { parts: CoreCatalogParts; problems: readonly Problem[] } {
  const problems: Problem[] = []
  const expand = (type: PageTypeDef<ItemPick>, picks: readonly ItemPick[]): readonly string[] => {
    const out: string[] = []
    const put = (id: string) => {
      if (!out.includes(id)) out.push(id)
    }
    for (const pick of picks) {
      if (typeof pick === "string") put(pick)
      else
        for (const item of given.items.filter(i => i.capabilities.includes(pick.capability))) {
          if (item.kind !== "shape")
            problems.push(problem("E069", { id: type.id, capability: pick.capability, ref: item.id }))
          else put(item.id)
        }
    }
    return out
  }
  const picks = (list: readonly ItemPick[]) => list.some(p => typeof p !== "string")
  // slide.scaled の形: 印は広げた slide.allowed の中から選び、allowed の順にそろえる。id で書いた物は allowed に無くても後ろに残す（台帳の確かめが E433 で断る）
  const scaledOf = (
    scaled: { items: readonly ItemPick[]; scale: number },
    allowed: readonly string[],
  ): { items: readonly string[]; scale: number } => {
    const named = scaled.items.filter((p): p is string => typeof p === "string")
    const caps = scaled.items.flatMap(p => (typeof p === "string" ? [] : [p.capability]))
    const picked = (id: string) =>
      named.includes(id) || caps.some(c => given.items.find(i => i.id === id)?.capabilities.includes(c))
    return { ...scaled, items: [...allowed.filter(picked), ...named.filter(id => !allowed.includes(id))] }
  }
  const pageTypes = given.pageTypes.map((t): PageTypeDef => {
    // 印の無いタイプは、渡された定義のまま
    if (!picks(t.items.allowed) && !picks(t.slide?.allowed ?? []) && !picks(t.slide?.scaled?.items ?? []))
      return t as PageTypeDef
    const { items, slide, ...rest } = t
    const expandSlide = (s: NonNullable<typeof slide>) => {
      const { scaled, ...kept } = s
      const allowed = expand(t, s.allowed)
      return { ...kept, allowed, ...(scaled && { scaled: scaledOf(scaled, allowed) }) }
    }
    return {
      ...rest,
      items: { ...items, allowed: expand(t, items.allowed) },
      ...(slide && { slide: expandSlide(slide) }),
    }
  })
  return { parts: { ...given, pageTypes }, problems }
}

// 道具の joins で入る道具を、組の並びの後ろに足した定義の組（道具の並びの順。組がもう並べた道具は足さない。名乗った組が無くても断らない）
function withJoinedTools(parts: CoreCatalogParts): CoreCatalogParts {
  const joining = parts.tools.filter(t => t.joins !== undefined)
  if (joining.length === 0) return parts
  const joins = (tool: ToolDef, set: string) =>
    tool.joins === EVERY_TOOL_SET || ((tool.joins as readonly string[] | undefined)?.includes(set) ?? false)
  const toolSets = parts.toolSets.map(set => {
    const added = joining
      .filter(t => joins(t, set.id) && !(set.tools as readonly string[]).includes(t.id))
      .map(t => t.id as ToolId)
    return added.length === 0 ? set : { ...set, tools: [...set.tools, ...added] }
  })
  return { ...parts, toolSets }
}

// 選んだ設定の項目を、項目の id を鍵にした settings のフィールドにする。
// 機能台帳に無い項目（プラグインを外したなど）は、そのまま残す（機能台帳にあって選んでいない項目があれば形に合わない）
function settingsField(parts: CoreCatalogParts, ids: readonly string[]): Record<string, z.ZodType> {
  const settings = byId(parts.settings)
  const defs = ids.flatMap(id => settings.get(id) ?? [])
  return {
    settings: z
      .object(Object.fromEntries(defs.map(d => [d.id, d.schema.optional()])))
      .catchall(z.unknown())
      .superRefine((v, ctx) => {
        for (const k of Object.keys(v))
          if (!ids.includes(k) && settings.has(k)) ctx.addIssue({ code: "custom", path: [k], message: "not selected" })
      })
      .optional(),
  }
}

// ステージエントリが持つ設定の項目（holder が "outermost" の項目）の id
export const outermostIds = (parts: CoreCatalogParts): string[] =>
  parts.settings.filter(d => d.holder === "outermost").map(d => d.id)
// ステージエントリが持つ設定の項目（holder が "outermost" の項目）の全部の settings のフィールド（ブック・ブックの外のバインダが持つ。ブックの外のページ 1 枚は、タイプが選んだページの項目と合わせて持つ）
const outermostSettingsField = (parts: CoreCatalogParts): Record<string, z.ZodType> =>
  settingsField(parts, outermostIds(parts))

// タイプのページのデータの形: 土台のページのフィールド（type はそのタイプの id だけ）・タイプがページに足すフィールド（fields）・
// タイプが選んだアイテムを置いた並び（items）・形だけの並び（slide）・設定の項目（settings。タイプが選んだページの項目だけ。
// ステージエントリが持つ項目の値は、ブックかバインダの中のページは持てない）
function buildPageSchema(parts: CoreCatalogParts, t: PageTypeDef, slideShapes: SlideShapes): z.ZodObject {
  const items = byId(parts.items)
  const allowed = t.items.allowed.flatMap(id => items.get(id) ?? [])
  // 機能台帳に無いアイテム（プラグインを外したなど）: id と item だけを確かめ、ほかのフィールドはそのまま残す
  const unknownItem = z.looseObject({ id: z.string().min(1), item: z.string().refine(id => !items.has(id)) })
  // 子の形（shapes の中）に入るのは、タイプが選んだ形と機能台帳に無いアイテム（何段でも同じ）
  const child: z.ZodType = z.lazy(() => childShape)
  const placed = allowed.map(def => placedSchema(def, child))
  const [firstShape, ...moreShapes] = placed.flatMap((schema, i) => {
    const def = allowed[i]
    if (def?.kind !== "shape") return []
    if (!t.items.edgeAttachment || def.capabilities.includes("nests")) return [schema]
    return [shapeSchema(def, child, false, true)]
  })
  const childShape = firstShape
    ? z.union([z.discriminatedUnion("item", [firstShape, ...moreShapes]), unknownItem])
    : unknownItem
  const [one, ...more] = placed
  return PageSchema.extend({
    type: z.literal(t.id),
    ...t.fields,
    items: z.array(one ? z.union([z.discriminatedUnion("item", [one, ...more]), unknownItem]) : unknownItem).optional(),
    ...slideField(t, items, slideShapes),
    ...settingsField(parts, t.settings ?? []),
  })
}

// 参照エントリが指す物: ページかバインダと、その id（ブックのデータと、参照エントリを置くアクションの引数）
export const REFERENCE_OF = z.strictObject({ kind: z.enum(["page", "binder"]), id: idRef(z.string().min(1)) })

// ブックのデータの形: 名前 title（1 字以上）・ロック locked・並び lineup・ステージエントリが持つ設定の項目（holder が "outermost" の項目）。
// エントリ 1 つは、ページ（kind が "page"。タイプごとの形のどれか）か、1 つのタイプのページだけを入れるバインダ（中身も同じ並びで、入るのはページだけ。
// ブックの中のバインダは、機能台帳に在る設定の項目の値を持てない）か、ほかの所のページかバインダを id で指す参照エントリ（kind が "reference"）
function buildBookSchema(parts: CoreCatalogParts, pageSchemas: ReadonlyMap<string, z.ZodObject>): z.ZodType {
  const [first, ...rest] = [...pageSchemas.values()]
  if (!first) return fail("E015")
  const page = z.discriminatedUnion("type", [first, ...rest])
  const binderEntry = z.strictObject({
    kind: z.literal("binder"),
    id: z.string().min(1),
    title: z.string().min(1),
    pageType: z.string().min(1),
    lineup: z.array(page),
    background: page.optional(),
    ...settingsField(parts, []),
  })
  const referenceEntry = z.strictObject({
    kind: z.literal("reference"),
    id: z.string().min(1),
    of: REFERENCE_OF,
  })
  return z.strictObject({
    id: z.string().min(1),
    title: z.string().min(1),
    locked: z.literal(true).optional(),
    lineup: z.array(z.union([page, binderEntry, referenceEntry])),
    ...outermostSettingsField(parts),
  })
}

// slide に置いた形のデータの形を、アイテムの id と拡大率を持つかで引く表（ページのタイプをまたいで同じ形を使い回す。zod の形を作るのは重い）
type SlideShapes = Map<string, z.ZodObject>

// ページの slide（形だけの並び）: タイプが選んだ形を置いた並び。選んでいなければフィールドを足さない。
// 機能台帳に無いアイテム（プラグインを外したなど）は、items と同じく id と item だけを確かめて残す
function slideField(
  t: PageTypeDef,
  items: ReadonlyMap<string, ItemDef>,
  slideShapes: SlideShapes,
): Record<string, z.ZodType> {
  if (!t.slide) return {}
  const shapes = t.slide.allowed.flatMap(id => {
    const def = items.get(id)
    if (def?.kind !== "shape") return []
    const key = `${id} ${slideScaledOf(t, id) !== undefined}`
    const schema = slideShapes.get(key) ?? slideShapeSchema(t, def)
    slideShapes.set(key, schema)
    return [schema]
  })
  const unknown = z.looseObject({ id: z.string().min(1), item: z.string().refine(id => !items.has(id)) })
  const [one, ...more] = shapes
  return { slide: z.array(one ? z.union([z.discriminatedUnion("item", [one, ...more]), unknown]) : unknown).optional() }
}

// ページのタイプは、データのタイプが表に無ければ error。ほかの定義は catalog.items.get(id) などで引き、知らない id なら undefined
// （データに残った、外したプラグインのアイテムなど）
export function pageType(catalog: CoreCatalog, id: string): PageTypeDef {
  return catalog.pageTypes.get(id) ?? fail("E101", { id })
}
