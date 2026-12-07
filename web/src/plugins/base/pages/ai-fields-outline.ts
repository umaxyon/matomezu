// AI の read_page の目次（outline）と item で、ページのフィールドを目次で見せる口: 中身が大きくなるフィールド（用語集の用語の行など）を持つページのタイプが、定義の aiFieldsOutline で答える。
// 目次ではそのフィールドの代わりに目次を、item では id で引いた 1 つを答える（書かないフィールドは目次でもそのまま。全文は変わらない）
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"

// 目次で見せるフィールドを持つページ（ページの JSON のまま）
export type AiOutlinedPage = Readonly<Record<string, unknown>>

// フィールド 1 つの見せ方: ページ page のそのフィールドの目次（item で引く id を入れる）と、id で引く 1 つ（無ければ undefined）
export interface AiFieldOutline {
  outlineOf(page: AiOutlinedPage): unknown
  itemOf(page: AiOutlinedPage, id: string): unknown
}

// ページのタイプの定義に書く物: AI 向けの説明（英語。目次の形と item の引き方。actions のページのタイプの全文に出す）と、目次で見せるフィールド（名前 → 見せ方）
export interface AiFieldsOutlineDef {
  aiDescription: string
  fields: Readonly<Record<string, AiFieldOutline>>
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // AI の read_page の目次と item で、フィールドを目次で見せる
    aiFieldsOutline?: AiFieldsOutlineDef
  }
}

const outlinedFieldsOf = (catalog: CoreCatalog, page: AiOutlinedPage): readonly [string, AiFieldOutline][] => {
  const def = typeof page.type === "string" ? catalog.pageTypes.get(page.type)?.aiFieldsOutline : undefined
  return Object.entries(def?.fields ?? {}).filter(([name]) => page[name] !== undefined)
}

// ページ page の、タイプが名乗ったフィールドを目次に替えたページ（名乗ったフィールドが無ければ page のまま）
export function withFieldsOutlined<P extends AiOutlinedPage>(catalog: CoreCatalog, page: P): P {
  const fields = outlinedFieldsOf(catalog, page)
  if (fields.length === 0) return page
  return { ...page, ...Object.fromEntries(fields.map(([name, f]) => [name, f.outlineOf(page)])) }
}

// ページ page の、目次で見せるフィールドの中の id の 1 つ（無ければ undefined）
export function fieldItemOf(catalog: CoreCatalog, page: AiOutlinedPage, id: string): unknown {
  for (const [, f] of outlinedFieldsOf(catalog, page)) {
    const found = f.itemOf(page, id)
    if (found !== undefined) return found
  }
  return undefined
}

// aiFieldsOutline に書けるのは、そのタイプのフィールドだけ
export const AI_FIELDS_OUTLINE_CHECK: CatalogCheckDef = catalog =>
  [...catalog.pageTypes.values()].flatMap(t =>
    Object.keys(t.aiFieldsOutline?.fields ?? {}).flatMap(field =>
      t.fields && field in t.fields ? [] : [problem("E154", { id: t.id, field })],
    ),
  )
