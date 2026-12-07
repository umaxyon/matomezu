// プラグインに渡す並び: プラグイン（base を含む）が読む書庫の並びとブックの並びは、隠しページ（ページメタの hidden）を除いた物にする。
// 渡す入口（ui/store-context.tsx の useMatomezuState・useReadState と、コマンドの文脈）がこれを通し、呼び手ごとには絞らない。
// 素の並び（隠しページ入り）は、core の書く所・確かめる所と、土台の行えるかを問う所・コマンドの文脈を組む所だけが読む

import { foldersWithoutHiddenOf, shownLineupOf } from "../core/book"
import type { Books } from "../core/library"
import type { MatomezuState } from "./state"

// ブックの表 books の、どのブックの並びも shownLineupOf にした表（隠しページが無ければ books のまま。同じ表には同じ値）
const booksKept = new WeakMap<Books, Books>()
export function shownBooksOf(books: Books): Books {
  const hit = booksKept.get(books)
  if (hit) return hit
  const changed = Object.values(books).flatMap(b => {
    const shown = shownLineupOf(b)
    return shown === b ? [] : [[b.id, shown] as const]
  })
  const shown = changed.length === 0 ? books : { ...books, ...Object.fromEntries(changed) }
  booksKept.set(books, shown)
  return shown
}

// 状態 state の、フォルダの表とブックの表の並びから隠しページを除いた状態（ほかはそのまま。隠しページが無ければ state のまま。同じ状態には同じ値）
const statesKept = new WeakMap<MatomezuState, MatomezuState>()
export function shownStateOf(state: MatomezuState): MatomezuState {
  const hit = statesKept.get(state)
  if (hit) return hit
  const folders = foldersWithoutHiddenOf(state)
  const books = shownBooksOf(state.books)
  const shown = folders === state.folders && books === state.books ? state : { ...state, folders, books }
  statesKept.set(state, shown)
  return shown
}
