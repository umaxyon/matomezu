// 描いている場所のステージの、印刷プレビューで開いているステージエントリ（previewed.ts）を引くフック

import { useMemo } from "react"
import { lineupOf, referencesOf } from "../../../core/book"
import { outsidePageIn } from "../../../core/folders-tree"
import { openedEntry, type PrintRange, printRangeOf, WHOLE_RANGE } from "../../../core/stage"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../../../store/commands/def"
import { useStageHere } from "../../../ui/scope"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { useBook, useOutsideBinder } from "../../../ui/view-hooks"
import { settingValue } from "../book-settings"
import { type PreviewedEntry, previewedOf } from "./previewed"
import { type ReferredPage, referredLineup } from "./referred"
import { type BackgroundPrint, PRINT_PREVIEW_BACKGROUND } from "./settings"

// 描いている場所のステージの、印刷プレビューで開いているステージエントリ（何も開いていなければ null）。並べるエントリは、ステージの印刷範囲で絞る
export function usePreviewed(): PreviewedEntry | null {
  const range = useStageHere(printRangeOf)
  return usePreviewedIn(range)
}

// 同じく、印刷範囲で絞らない物（右サイドパネルの印刷範囲のチェックが、選べる物を並べる）
export const useWholePreviewed = (): PreviewedEntry | null => usePreviewedIn(WHOLE_RANGE)

// 同じく、印刷範囲 range で絞った物（印刷の前のチェックが、開こうとした範囲で確かめる）
export function usePreviewedIn(range: PrintRange): PreviewedEntry | null {
  const shownBook = useBook()
  const shownBinder = useOutsideBinder()
  const book = shownBook === NO_BOOK ? null : shownBook
  const binder = shownBinder === NO_OUTSIDE_BINDER ? null : shownBinder
  // 開いているのがブックの外のページ 1 枚なら、そのページ
  const page = useStageHere((st, s) => {
    const entry = openedEntry(st?.opened)
    return entry?.kind === "page" ? (outsidePageIn(s, entry.id) ?? null) : null
  })
  return useMemo(() => previewedOf(book, binder, page, range), [book, binder, page, range])
}

// 描いている場所のステージで開いているステージエントリの、背景の印刷の設定の値（何も開いていなければ既定の値）
export function useBackgroundPrint(): BackgroundPrint {
  const catalog = useCatalog().core
  const previewed = usePreviewed()
  return previewed
    ? settingValue(catalog, previewed.holder, PRINT_PREVIEW_BACKGROUND)
    : PRINT_PREVIEW_BACKGROUND.default
}

// 刷る物: previewed の並びの参照エントリを指す先の物に置き換えたステージエントリ（指す先が見えない物は飛ばす）と、置き換えたページの id → 持ち主と参照エントリ。
// 境目をまたぐ形の確かめは置き換える前の previewed で行う（指す先の形は、置いたブックからは直せない）
const NOT_REFERRED: ReadonlyMap<string, ReferredPage> = new Map()
export function usePrinted(previewed: PreviewedEntry | null): {
  printed: PreviewedEntry | null
  referred: ReadonlyMap<string, ReferredPage>
} {
  const books = useMatomezuState(s => s.books)
  const pages = useMatomezuState(s => s.pages)
  const folders = useMatomezuState(s => s.folders)
  return useMemo(() => {
    if (!previewed || referencesOf(previewed).length === 0) return { printed: previewed, referred: NOT_REFERRED }
    const done = referredLineup({ books, pages, folders }, lineupOf(previewed))
    return { printed: { ...previewed, lineup: done.lineup }, referred: done.referred }
  }, [previewed, books, pages, folders])
}
