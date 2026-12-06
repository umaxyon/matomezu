// 印刷する並びの参照エントリを、指す先の物に置き換える

import { findBinder, NO_BINDER, shownLineupOf } from "../../../core/book"
import { outsideBinderIn } from "../../../core/folders-tree"
import { type LibraryAndBooks, openablePage } from "../../../core/library"
import { targetInSight, UNSEEN } from "../../../core/references"
import type { AnyPage, BinderEntry, LineupEntry } from "../../../core/schema/book"

// 並び lineup の参照エントリを、指す先の物（ページかバインダ。中身ごと）に置き換えた並びと、置き換えたページの id → そのページを持つステージエントリの id と参照エントリの id。
// 指す先が見えない物・空のバインダは除く（印刷が、参照エントリも並びの所に刷り、No Data の物は飛ばすのに使う）
export interface ReferredPage {
  outermost: string
  reference: string
}
export function referredLineup(
  from: LibraryAndBooks,
  lineup: readonly LineupEntry[],
): { lineup: (AnyPage | BinderEntry)[]; referred: ReadonlyMap<string, ReferredPage> } {
  const referred = new Map<string, ReferredPage>()
  const out = lineup.flatMap((e): (AnyPage | BinderEntry)[] => {
    if (e.kind !== "reference") return [e]
    const found = targetInSight(from, e)
    if (found === UNSEEN) return []
    const first = found.kind === "page" ? found.page.id : found.binder.lineup[0]?.id
    const at = first === undefined ? undefined : openablePage(from, first)
    if (!at) return []
    const mark = (page: string) => referred.set(page, { outermost: at.outermost.id, reference: e.id })
    if (found.kind === "page") {
      mark(at.page.id)
      return [at.page as AnyPage]
    }
    const book = at.outermost.kind === "book" ? from.books[at.outermost.id] : undefined
    const whole = book ? findBinder(book, found.binder.id) : (outsideBinderIn(from, found.binder.id) ?? NO_BINDER)
    if (whole === NO_BINDER) return []
    const binder = shownLineupOf(whole)
    for (const p of binder.lineup) mark(p.id)
    return [binder]
  })
  return { lineup: out, referred }
}
