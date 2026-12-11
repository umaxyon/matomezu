// ブックを写す: 書庫の entry-duplicate がブックを写すときの本体。中のページ・バインダは、ページとバインダの複製と同じく写し、参照エントリは同じ先を指す物を置く

import { NO_BINDER } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import type { ItemPage } from "../../../core/placed"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import { renewedIds } from "../utils/ids"
import { addBinder, addPage, addReference } from "../utils/lineup"
import { copiedBackground, withPagesCopied } from "./binders"
import { duplicateProblem, UNRENEWABLE_DECLINED } from "./page-duplicate"

// 中の参照エントリの指す先がもう指せない（ゴミ箱・読めない物のフォルダに居るなど）ブックの複製の断りの種類
export const UNSEEN_REFERENCE = kit.name("unseen-reference")

// ブック source を、名前 title で写したブック（id・中の物の id は全部新しく、ロックは写さない。ブックの設定は写す）。
// 複製できないページ・id を振り直すと壊れる形があれば、その断り
export function duplicatedBook(
  catalog: CoreCatalog,
  source: Book,
  title: string,
  newId: () => string,
): Book | Declined {
  const { id: _id, locked: _locked, lineup, ...fields } = source
  let next: Book = { ...fields, id: newId(), title, lineup: [] }
  for (const entry of lineup) {
    if (entry.kind === "reference") {
      next = addReference(next, entry.of, newId).book
      continue
    }
    if (entry.kind === "binder") {
      const { id: _binder, kind: _kind, lineup: pages, background, ...rest } = entry
      const made = addBinder(next, { ...rest, ...copiedBackground(catalog, background, newId) }, newId)
      const filled = withPagesCopied(catalog, made.book, made.binder, pages, newId)
      if ("declined" in filled) return filled
      next = filled.book
      continue
    }
    const page = entry as ItemPage
    const problem = duplicateProblem(catalog, page)
    if (problem === "content") return UNRENEWABLE_DECLINED
    if (problem) return { declined: `page: ${page.type} pages cannot be duplicated` }
    const { id: _page, locked: _pageLocked, ...content } = page
    const added = addPage(next, renewedIds(catalog, page, content, newId), {}, newId)
    if (added === NO_BINDER) return { declined: "the copy of the book did not take its pages" }
    next = added.book
  }
  return next
}
