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
    // そのページに結び付くレコード（対象の定義の boundEntry。ノートの行など）を持つタイプが書く、それをまとめて呼ぶ名前
    // （ワークルームを消す・引き継がずに入り直す確かめに、消える数と出す。無ければレコードの種類の名前）
    workroomPageLines?: MessageKey
  }
}

// ページ page が、タイプ type のページで、フィールドの値が fields のとおりか
export const isWorkroomPage = (page: Readonly<Record<string, unknown>>, type: string, fields: WorkroomPage["fields"]) =>
  page.type === type && Object.entries(fields).every(([k, v]) => page[k] === v)

// ブック book に、機能台帳のタイプが名乗ったページのうち欠けている物を先頭に（名乗った順に）足したブック（足せなければ、page-add の断りのわけ）
export function withWorkroomPages(
  book: Book,
  ctx: Pick<ActionContext, "catalog" | "lang" | "naming" | "newId">,
): Book | NotWritten {
  let next = book
  let index = 0
  for (const type of ctx.catalog.pageTypes.values())
    for (const wanted of type.workroomPages ?? []) {
      const pages = pagesOf(next) as readonly Readonly<Record<string, unknown>>[]
      if (pages.some(p => isWorkroomPage(p, type.id, wanted.fields))) continue
      const title = translate(ctx.catalog.messages, ctx.naming.lang, wanted.title)
      const at = Math.min(index++, next.lineup.length)
      const made = pageAddedTo(
        ctx.catalog,
        next,
        { type: type.id, title, fields: { ...wanted.fields }, index: at },
        ctx,
      )
      if ("declined" in made) return made
      next = made.book
    }
  return next
}
