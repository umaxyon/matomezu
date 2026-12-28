// ステージで開いている物の並び（ブックが対象のアクションの宛先になる物）
import type { BinderEntry, Book, StageLineup } from "../../../core/schema/book"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../../../store/commands/def"

// 開いている物の並びが無いときの値（ブックもブックの外のバインダも開いていない）
export const NO_LINEUP = "none"

// 開いているブック book か、開いているブックの外のバインダ binder（その id と、そのバインダ 1 つだけの並び）
export function openedLineup(
  book: Book | typeof NO_BOOK,
  binder: BinderEntry | typeof NO_OUTSIDE_BINDER,
): StageLineup | typeof NO_LINEUP {
  if (book !== NO_BOOK) return book
  return binder === NO_OUTSIDE_BINDER ? NO_LINEUP : { id: binder.id, lineup: [binder] }
}
