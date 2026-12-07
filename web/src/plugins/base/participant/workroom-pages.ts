// ワークルーム自身のワーカーブックにいつも置くページ: タイプの定義の workroomPages に書いた物（フィールドの値 1 つにつき 1 枚）。
// ワークルーム自身のワーカーブックを変える書き込み（editWorkerBook）が、欠けている物を同じ書き込みで足す。
// バックヤードのブックにいつも置くページ（タイプの定義の backyardPages）も同じ形で、バックヤードの持ち主がブックを作る・変える書き込みで足す
import { pagesOf } from "../../../core/book"
import type { BackyardId, MessageKey } from "../../../core/catalog"
import type { ActionContext } from "../../../core/def/action"
import type { PageTypeDef } from "../../../core/def/page-type"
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
    // バックヤードのブックにいつも置くページ（1 つにつき、そのバックヤードのブック 1 冊に 1 枚。足すのはバックヤードの持ち主）
    backyardPages?: readonly BackyardPage[]
  }
}

// バックヤードのブックに置く 1 枚: どのバックヤードのブックか（バックヤードの定義の id）と、ワークルーム自身のワーカーブックに置く物と同じ形
interface BackyardPage extends WorkroomPage {
  backyard: BackyardId
}

// ページ page が、タイプ type のページで、フィールドの値が fields のとおりか
export const isWorkroomPage = (page: Readonly<Record<string, unknown>>, type: string, fields: WorkroomPage["fields"]) =>
  page.type === type && Object.entries(fields).every(([k, v]) => page[k] === v)

type PagesContext = Pick<ActionContext, "catalog" | "lang" | "naming" | "newId" | "hiddenPageIn">

// ブック book に、機能台帳のタイプが workroomPages で名乗ったページのうち欠けている物を名乗った順の位置に足したブック（足せなければ、page-add の断りのわけ）
export const withWorkroomPages = (book: Book, ctx: PagesContext): Book | NotWritten =>
  withNamedPages(book, ctx, type => type.workroomPages ?? [])

// バックヤード backyard のブック book に、機能台帳のタイプが backyardPages で名乗ったページのうち欠けている物を名乗った順の位置に足したブック（形は withWorkroomPages と同じ）
export const withBackyardPages = (book: Book, backyard: string, ctx: PagesContext): Book | NotWritten =>
  withNamedPages(book, ctx, type => (type.backyardPages ?? []).filter(p => p.backyard === backyard))

// ブック book の並びの、ページ page の入っている所（ブックの中のバインダの中なら、そのバインダの所）
const lineupIndexOf = (book: Book, page: string): number =>
  book.lineup.findIndex(
    e => e.id === page || ("lineup" in e && (e.lineup as readonly { id: string }[]).some(p => p.id === page)),
  )

// ブック book に、タイプごとに wantedOf が答えるページのうち欠けている物（隠しページも在ると数える。ctx.hiddenPageIn）を、名乗った順の位置に足したブック
// （先頭から並べ、在る物はその後ろへ進む。在る物を動かしはしない）
function withNamedPages(
  book: Book,
  ctx: PagesContext,
  wantedOf: (type: PageTypeDef) => readonly WorkroomPage[],
): Book | NotWritten {
  let next = book
  let index = 0
  for (const type of ctx.catalog.pageTypes.values())
    for (const wanted of wantedOf(type)) {
      const pages = pagesOf(next) as readonly Readonly<Record<string, unknown>>[]
      const found = pages.find(p => isWorkroomPage(p, type.id, wanted.fields))
      if (found) {
        // 在る物の後ろから足す（欠けた物が、名乗った順の位置に入る）
        index = Math.max(index, lineupIndexOf(next, found.id as string) + 1)
        continue
      }
      // 隠しページも在ると数える（隠したページを、もう 1 枚足さない。並びに無いので、足す位置は進めない）
      if (ctx.hiddenPageIn?.(book.id, { type: type.id, fields: wanted.fields })) continue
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
