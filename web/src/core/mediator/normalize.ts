// ノーマライズステップ（core/def/normalize-step.ts）を当てる所: アクションの run が返したページを、並びの順に整える
import { allPagesOf, findActionPage, foundPage, NO_PAGE, putPage } from "../book"
import { pageChangeOf } from "../changes"
import type { CoreCatalog } from "../core-catalog"
import type { ActionDef, Declined } from "../def/action"
import { brokenResult } from "../perform-refusals"
import type { ItemPage } from "../placed"
import type { Book } from "../schema/book"

// アクションの前のページ before（作ったページなら undefined）と run が返したページ after を、ノーマライズステップ（core/def/normalize-step.ts）を順にかけて整えたもの。
// run がステップだけが書くページのフィールドを変えていたら（前の状態に戻すアクションを除く）、アクションの作りの間違いとして断る。整えられなければ、ステップの断り
export function normalizedPage(
  catalog: CoreCatalog,
  action: ActionDef,
  before: ItemPage | undefined,
  after: ItemPage,
): ItemPage | Declined {
  const changed = new Set(pageChangeOf(after.id, before, after).fields)
  let next = after
  for (const step of catalog.normalizeSteps) {
    const by = step.restoring?.includes(action.id) ? "restore" : "edit"
    const written = by === "edit" ? step.pageFields.filter(f => changed.has(f)) : []
    if (written.length > 0)
      return {
        declined: brokenResult(action.id, `the rule that an action does not write ${written.join(", ")} of a page`)
          .detail,
      }
    const done = step.normalize(before ?? NO_PAGE, next, catalog, by)
    if ("declined" in done) return done
    next = done
  }
  return next
}

// アクションが返したブック after のページを 1 枚ずつ、行う前のブック before の同じページと比べて整えたブック（どれかが整えられなければ、その断り）
export function normalized(catalog: CoreCatalog, action: ActionDef, before: Book, after: Book): Book | Declined {
  let next = after
  for (const page of allPagesOf(after)) {
    const done = normalizedPage(catalog, action, foundPage(findActionPage(before, page.id)), page)
    if ("declined" in done) return done
    if (done !== page) next = putPage(next, done)
  }
  return next
}
