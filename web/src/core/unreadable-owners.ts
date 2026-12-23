// 読めない物の持ち主: 読めない物のフォルダの物 1 つが、どのプラグインの定義のせいで読めないか（プラグインの id の集まり）。
// 読めるかは core/book-read.ts の確かめる関数が決め、ここは決まった訳（番号）から、原因の定義を今の機能台帳で引くだけ（データには書かない）。
// 引けない物（並びの決まりを守らないブック・設定の項目に依らずに形に合わないブックとバインダ）は、持ち主の無い物（空の集まり）

import { unreadableCodeOf } from "./book-read"
import { type CoreCatalog, outermostIds } from "./core-catalog"
import type { PageTypeDef } from "./def/page-type"
import { type MovedCode, rawContainedOf } from "./folders"
import { splitId } from "./names"
import { newerIn } from "./page-versions"
import { brokenConnectors, connectorSchema, type ItemPage, shapeSchema, slideShapeSchema } from "./placed"

type Row = Readonly<Record<string, unknown>>

const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v)
const listOf = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])

// 定義の id の持ち主（プラグインの id）。土台の言葉（: の無い id）は持ち主が無い
const ownerOf = (id: unknown): string[] => {
  if (typeof id !== "string") return []
  const { owner } = splitId(id)
  return owner === null ? [] : [owner]
}

// 読めない物 1 つ（読めない物のフォルダの直下の物）の持ち主: 種類 kind・訳の番号 code・置き場所から読んだままの行 row・
// ステージエントリだったか outermost（ブックの外のページ 1 枚とバインダ。ブックはいつもそう。ステージエントリの設定の項目を持てるのは、これだけ）。
// バインダは、中のページの行を pageRow で引く
export function unreadableOwners(
  catalog: CoreCatalog,
  unit: { kind: string; code: MovedCode; row: unknown; outermost: boolean },
  pageRow: (id: string) => unknown,
): ReadonlySet<string> {
  const { kind, code, row } = unit
  if (!isRow(row)) return new Set()
  const stageIds = unit.outermost || kind === "book" ? outermostIds(catalog.parts) : []
  if (kind === "page") return new Set(pageOwners(catalog, code, row, stageIds))
  if (kind === "book") return new Set(code === "W005" ? settingOwners(catalog, row.settings, stageIds, []) : [])
  if (kind !== "binder") return new Set()
  if (code === "W027") return new Set(ownerOf(row.pageType))
  // 設定の項目の形に合わないバインダ（ブックの中のバインダは、どの項目も持てない）
  if (code === "W028") {
    const misfits = settingOwners(catalog, row.settings, stageIds, [])
    if (misfits.length > 0) return new Set(misfits)
  }
  const owners = new Set<string>()
  for (const e of rawContainedOf(row)) {
    const id = isRow(e) ? e.id : undefined
    const page = typeof id === "string" ? pageRow(id) : undefined
    if (!isRow(page)) continue
    const inner = unreadableCodeOf(catalog, page, false)
    if (inner !== null) for (const o of pageOwners(catalog, inner, page, [])) owners.add(o)
  }
  // 中のページが読めるのにバインダごと読めないのは、バインダの決まり（タイプの holds）を守らないとき
  if (owners.size === 0 && code === "W029") return new Set(ownerOf(row.pageType))
  return owners
}

// 読めないページ 1 枚 row の持ち主（訳 code ごと）。stageIds は、ページが持てるステージエントリの設定の項目の id（ブックの外のページ 1 枚だけが持てる）
function pageOwners(catalog: CoreCatalog, code: MovedCode, row: Row, stageIds: readonly string[]): string[] {
  const type = ownerOf(row.type)
  if (code === "W027") return type
  if (code === "W041") return [...new Set(newerIn(catalog, row).flatMap(ownerOf))]
  const def = typeof row.type === "string" ? catalog.pageTypes.get(row.type) : undefined
  if (!def) return type
  if (code === "W028") {
    const misfits = [
      ...new Set([
        ...misfitOwners(catalog, row, def),
        ...settingOwners(catalog, row.settings, [...(def.settings ?? []), ...stageIds], type),
      ]),
    ]
    return misfits.length > 0 ? misfits : type
  }
  if (code === "W029") {
    // タイプの決まり（holds・ブックの外に置けないタイプ）を破ればタイプの持ち主、つなぐものの決まりを破ればそのつなぐものの持ち主
    const page = parsedPage(catalog, row)
    if (!page) return type
    const broken = brokenConnectors(catalog, page).flatMap(c => ownerOf(c.id))
    const typeHolds = def.holds?.(page, catalog) ?? true
    return [...new Set([...(typeHolds && broken.length > 0 ? [] : type), ...broken])]
  }
  return []
}

// タイプの形で読んだページ（ブックの外のページ 1 枚の形か、ブックかバインダの中のページの形）
function parsedPage(catalog: CoreCatalog, row: Row): ItemPage | undefined {
  const type = row.type as string
  for (const schemas of [catalog.outermostPageSchemas, catalog.pageSchemas]) {
    const parsed = schemas.get(type)?.safeParse(row)
    if (parsed?.success) return parsed.data as ItemPage
  }
  return undefined
}

// 置いたアイテムのうち、自分の定義の形に合わない物と、タイプが選んでいない物の持ち主（items と slide、子の形も何段でも）。
// 合わない物は、そのアイテムの持ち主。選ばれていない物は、選ぶタイプの持ち主
function misfitOwners(catalog: CoreCatalog, row: Row, type: PageTypeDef): string[] {
  const owners: string[] = []
  const typeOwner = ownerOf(row.type)
  const walk = (items: readonly unknown[], choice: readonly string[], onSlide: boolean, edge = false) => {
    for (const r of items) {
      if (!isRow(r) || typeof r.item !== "string") continue
      const def = catalog.items.get(r.item)
      if (!def) continue // 機能台帳に無いアイテムは、枠だけで読める
      if (!choice.includes(def.id)) {
        owners.push(...typeOwner)
        continue
      }
      const schema =
        def.kind === "connector"
          ? connectorSchema(def)
          : onSlide
            ? slideShapeSchema(type, def)
            : shapeSchema(def, undefined, false, edge)
      if (!schema.safeParse(r).success) owners.push(...ownerOf(def.id))
      walk(listOf(r.shapes), choice, false, type.items.edgeAttachment)
    }
  }
  walk(listOf(row.items), type.items.allowed, false)
  walk(listOf(row.slide), type.slide?.allowed ?? [], true)
  return [...new Set(owners)]
}

// 設定の項目の値 settings のうち、形に合わない物と、持てない物の持ち主。allowed は持てる項目の id、typeOwner は項目を選ぶタイプの持ち主（ブックとバインダは無い）。
// 値が項目の形に合わなければ、その項目の持ち主。持てない項目は、ページの項目でタイプの持ち主が在ればタイプの持ち主（タイプが選ばなくなった）、
// ほかはその項目の持ち主（項目の持つ所が変わった）。機能台帳に無い項目は、読めるので数えない
function settingOwners(
  catalog: CoreCatalog,
  settings: unknown,
  allowed: readonly string[],
  typeOwner: readonly string[],
): string[] {
  if (!isRow(settings)) return []
  const owners: string[] = []
  for (const [id, value] of Object.entries(settings)) {
    const def = catalog.settings.get(id)
    if (!def) continue
    if (!allowed.includes(id)) owners.push(...(def.holder === "page" && typeOwner.length > 0 ? typeOwner : ownerOf(id)))
    else if (!def.schema.safeParse(value).success) owners.push(...ownerOf(id))
  }
  return [...new Set(owners)]
}
