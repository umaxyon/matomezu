// プラグインに渡す状態: プラグイン（base を含む）が読む書庫の表とブックの並びは、隠しページ（ページメタの hidden）を除いた物にする。
// 渡す入口（ui/store-context.tsx の useMatomezuState・useReadState と、コマンドの文脈）がこれを通し、呼び手ごとには絞らない。
// 素の状態（隠しページ入り）は、core の書き込む所・確かめる所と、土台の行えるかを問う所・コマンドの文脈を組む所だけが読む

import { lineupWithoutHiddenOf } from "../core/book"
import { libraryWithoutHiddenOf } from "../core/hidden-library"
import type { Books } from "../core/library"
import type { MatomezuState } from "./state"

// ブックの表 books の、どのブックの並びも lineupWithoutHiddenOf にした表（隠しページが無ければ books のまま。同じ表には同じ値）
const booksKept = new WeakMap<Books, Books>()
export function booksWithoutHiddenOf(books: Books): Books {
  const hit = booksKept.get(books)
  if (hit) return hit
  const changed = Object.values(books).flatMap(b => {
    const without = lineupWithoutHiddenOf(b)
    return without === b ? [] : [[b.id, without] as const]
  })
  const without = changed.length === 0 ? books : { ...books, ...Object.fromEntries(changed) }
  booksKept.set(books, without)
  return without
}

// 状態 state の、書庫の表（ページとフォルダ。書庫が対象のアクションに渡す libraryWithoutHiddenOf と同じ形）とブックの並びから隠しページを除いた状態
// （ほかはそのまま。隠しページが無ければ state のまま。同じ状態には同じ値）
const statesKept = new WeakMap<MatomezuState, MatomezuState>()
export function stateWithoutHiddenOf(state: MatomezuState): MatomezuState {
  const hit = statesKept.get(state)
  if (hit) return hit
  const { pages, folders } = libraryWithoutHiddenOf(state)
  const books = booksWithoutHiddenOf(state.books)
  const same = pages === state.pages && folders === state.folders && books === state.books
  const without = same ? state : { ...state, pages, folders, books }
  statesKept.set(state, without)
  return without
}
