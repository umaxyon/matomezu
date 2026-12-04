// ワークルーム自身のワーカーブックにいつも置くページ: タイプの定義の workroomPages に書いた物（フィールドの値 1 つにつき 1 枚）。
// ワークルーム自身のワーカーブックを変える書き込み（editWorkerBook）が、欠けている物を同じ書き込みで足す
import { pagesOf } from "../../../core/book"
import type { MessageKey } from "../../../core/catalog"
import type { ActionContext } from "../../../core/def/action"
import { translate } from "../../../core/i18n/i18n"
import type { Book } from "../../../core/schema/book"
import { type NotWritten, pageAddedTo } from "../pages/page-add"

// ワークルーム自身のワーカーブックに置く 1 枚: ページの名前（足すときの利用者の設定の言語 ctx.naming で引く。AI が行っても利用者の言語）と、タイプのフィールドの値（どのページかはタイプとこの値で見分ける）
export interface WorkroomPage {
  title: MessageKey
  fields: Readonly<Record<string, string>>
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // ワークルーム自身のワーカーブックにいつも置くページ（1 つにつき 1 枚）
    workroomPages?: readonly WorkroomPage[]
  }
}

// ページ page が、タイプ type のページで、フィールドの値が fields のとおりか
export const isWorkroomPage = (page: Readonly<Record<string, unknown>>, type: string, fields: WorkroomPage["fields"]) =>
  page.type === type && Object.entries(fields).every(([k, v]) => page[k] === v)

// ブック book に、機能台帳のタイプが名乗ったページのうち欠けている物を最後に足したブック（足せなければ、page-add の断りのわけ）
export function withWorkroomPages(
  book: Book,
  ctx: Pick<ActionContext, "catalog" | "lang" | "naming" | "newId">,
): Book | NotWritten {
  let next = book
  for (const type of ctx.catalog.pageTypes.values())
    for (const wanted of type.workroomPages ?? []) {
      const pages = pagesOf(next) as readonly Readonly<Record<string, unknown>>[]
      if (pages.some(p => isWorkroomPage(p, type.id, wanted.fields))) continue
      const title = translate(ctx.catalog.messages, ctx.naming.lang, wanted.title)
      const made = pageAddedTo(ctx.catalog, next, { type: type.id, title, fields: { ...wanted.fields } }, ctx)
      if ("declined" in made) return made
      next = made.book
    }
  return next
}
