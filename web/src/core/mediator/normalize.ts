// ノーマライズステップ（core/def/normalize-step.ts）を当てる所: アクションの run が返したページを、並びの順に整える
import { allPagesOf, findActionPage, foundPage, NO_PAGE, putPage } from "../book"
import { pageChangeOf } from "../changes"
import type { CoreCatalog } from "../core-catalog"
import type { ActionDef } from "../def/action"
import type { ItemPage } from "../placed"
import type { Book } from "../schema/book"

// アクションの前のページ before（作ったページなら undefined）と run が返したページ after を、ノーマライズステップ（core/def/normalize-step.ts）を順にかけて整えたもの。
// run がステップだけが書くページのフィールドを変えていたら（前の状態に戻すアクションを除く）、または整えられなければ null
export function normalizedPage(
  catalog: CoreCatalog,
  action: ActionDef,
  before: ItemPage | undefined,
  after: ItemPage,
): ItemPage | null {
  const changed = new Set(pageChangeOf(after.id, before, after).fields)
  let next: ItemPage | null = after
  for (const step of catalog.normalizeSteps) {
    const by = step.restoring?.includes(action.id) ? "restore" : "edit"
    if (by === "edit" && step.pageFields.some(f => changed.has(f))) return null
    next = next && step.normalize(before ?? NO_PAGE, next, catalog, by)
  }
  return next
}

// アクションが返したブック after のページを 1 枚ずつ、行う前のブック before の同じページと比べて整えたブック（どれかが整えられなければ null）
export function normalized(catalog: CoreCatalog, action: ActionDef, before: Book, after: Book): Book | null {
  let next = after
  for (const page of allPagesOf(after)) {
    const done = normalizedPage(catalog, action, foundPage(findActionPage(before, page.id)), page)
    if (!done) return null
    if (done !== page) next = putPage(next, done)
  }
  return next
}
