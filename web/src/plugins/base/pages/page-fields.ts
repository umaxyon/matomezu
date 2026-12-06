// タイプがページに足したフィールド（fields。ツリーの根など）: base のアクション page-add・page-update が fields（フィールドの名前 → 値）で受け付ける。
// 受け方はタイプが決められる（pageFieldsInput。作るとき・直すときごとに、受ける形と、ページへの書き方）。決めていなければ、base は中身を解釈せず、
// タイプのフィールドの形で確かめて、書いたフィールドを丸ごと替える。書いたあとのページがタイプの形に合うかは、ブックのデータの形が確かめる。
// AI には、タイプごとの受ける形を引数の形に入れて見せる（fieldsArgs）

import { z } from "zod"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import type { Page } from "../../../core/schema/book"

export type FieldsOf = "add" | "update"

// タイプの受け方の 1 つ: 受ける形 args（機能台帳で変わる形、たとえば別のプラグインが足す値から選ぶ形は、台帳から作る関数）と、受けた値 input をページ page に書いて、書き足すフィールドを返す書き方 write
// （断るなら、どの引数か状態が合わないかを言う AI 向けの英語の文 declined。page-add・page-update はそのまま断りにする）。
// 書けるのはタイプがページに足したフィールドだけ（ほかのフィールドを返せば、タイプの誤りとして断る）。新しい id は makeId で振る（そのページの中身と重ならない）。
// result は、アクションの結果の fields に入れて返す物（振った id など）。形と書き方の型を合わせるには pageFieldsWay で作る
export interface PageFieldsWay<A extends z.ZodObject = z.ZodObject> {
  args: A | ((catalog: CoreCatalog) => A)
  write(
    page: Readonly<Record<string, unknown>>,
    input: z.infer<A>,
    makeId: () => string,
  ): { fields: Readonly<Record<string, unknown>>; result?: unknown } | { declined: string }
}

// 受ける形から書き方の input の型を決めて、受け方を作る
export const pageFieldsWay = <A extends z.ZodObject>(way: PageFieldsWay<A>): PageFieldsWay =>
  way as unknown as PageFieldsWay

// ページのフィールドの受け方（定義オブジェクトの拡張ポイントに書き足す。add は page-add、update は page-update。無いものは base の受け方）
declare module "../../../core/catalog" {
  interface PageTypeExtras {
    pageFieldsInput?: { add?: PageFieldsWay; update?: PageFieldsWay }
  }
}

// base の受け方の形: タイプのフィールドだけを、どれも書かなくてよい形で（フィールドの無いタイプは null）
function defaultArgs(catalog: CoreCatalog, type: string): z.ZodObject | null {
  const fields = pageType(catalog, type).fields ?? {}
  return Object.keys(fields).length > 0
    ? z.strictObject(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])))
    : null
}

const wayOf = (catalog: CoreCatalog, type: string, of: FieldsOf) => pageType(catalog, type).pageFieldsInput?.[of]

// タイプ type のページの、作るとき・直すときに受ける形（フィールドの無いタイプは null）
function fieldsArgsOf(catalog: CoreCatalog, type: string, of: FieldsOf): z.ZodObject | null {
  const args = wayOf(catalog, type, of)?.args
  return (typeof args === "function" ? args(catalog) : args) ?? defaultArgs(catalog, type)
}

// 渡したフィールド fields を受けて書いたページと、受け方の返した結果（形に合わない・フィールドの無いタイプ・受け方が断った・受け方がタイプのフィールドでない物を書いたなら、その断り）
export function writeFields<P extends Page>(
  catalog: CoreCatalog,
  page: P,
  fields: Readonly<Record<string, unknown>> | undefined,
  of: FieldsOf,
  makeId: () => string,
): { page: P; result?: unknown } | Declined {
  if (fields === undefined) return { page }
  const args = fieldsArgsOf(catalog, page.type, of)
  if (!args) return { declined: `fields: ${page.type} pages have no fields` }
  const parsed = args.safeParse(fields)
  if (!parsed.success) return fieldsDeclined(parsed.error.issues)
  const way = wayOf(catalog, page.type, of)
  if (!way) return { page: { ...page, ...parsed.data } }
  const written = way.write(page as Readonly<Record<string, unknown>>, parsed.data, makeId)
  if ("declined" in written) return { declined: written.declined }
  const own = pageType(catalog, page.type).fields ?? {}
  const foreign = Object.keys(written.fields).filter(k => !(k in own))
  if (foreign.length > 0)
    return {
      declined: `the ${page.type} page type wrote fields it does not hold (${foreign.join(", ")}); this is a fault of the action, not of the request: tell the user`,
    }
  return { page: { ...page, ...written.fields }, result: written.result }
}

// フィールドの形に合わなかった所 issues の、AI への断り
function fieldsDeclined(issues: readonly z.core.$ZodIssue[]): Declined {
  const reasons = issues.map(issue => {
    const at = ["fields", ...issue.path.map(String)].join(".")
    return issue.code === "unrecognized_keys"
      ? `${at} does not take ${issue.keys.join(", ")}`
      : `${at}: ${issue.message}`
  })
  return { declined: reasons.join("; ") }
}

// AI に見せる fields の形: フィールドを足したタイプごとの、作るとき・直すときに受ける形のどれか（説明にタイプの id）
export function fieldsArgs(catalog: CoreCatalog, of: FieldsOf): z.ZodType {
  const each = [...catalog.pageTypes.values()].flatMap(t => {
    const args = fieldsArgsOf(catalog, t.id, of)
    return args ? [args.describe(`page fields of ${t.id} pages`)] : []
  })
  const [first, ...rest] = each
  return first ? (rest.length ? z.union([first, ...rest]) : first) : z.strictObject({})
}
