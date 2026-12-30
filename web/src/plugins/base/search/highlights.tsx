// 検索の当たりを、ビューが光らせて見せる部品（見た目）: 開いているページの当たりと今の当たりを読むフック、閉じたときに今の当たりを受け取るフック
// （光らせるのは utils/highlight-ranges.tsx の useHighlightRanges）。
// どこを光らせるか（原文の位置から描いた要素の Range を作る）は、描いたビューが決める（ほかのプラグインのビューの中には手を入れない）

import { useCallback, useEffect, useMemo, useRef } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_PAGE } from "../../../core/stage"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { useCoreCatalog, usePageById } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { hitsIn, liveCurrent, ownerOfPiece, type PieceHit, searchableOf } from "./search"
import { SEARCH_PICK_STATE, SEARCH_STATE } from "./state"

// 光らせる名前（CSS の ::highlight() で色を付ける。base の SearchDialog.module.css）
export const SEARCH_HIGHLIGHT = "matomezu-search"
export const SEARCH_CURRENT_HIGHLIGHT = "matomezu-search-current"

// 描いている場所のステージのページ page で、光らせる当たり（検索ダイアログを閉じていれば無い）と今の当たり（このページに無ければ none）。当たりは検索単位の名前を添える
export function useSearchHits(page: string): { hits: readonly PieceHit[]; current: PieceHit | "none" } {
  const catalog = useCoreCatalog()
  const shown = usePageById(page)
  // 読むのは探す字と今の当たりだけで、範囲 scope は読まない（開いているページだけを光らせる）ので、useSearchHere を通さない
  const search = usePluginState(kit, SEARCH_STATE)
  return useMemo(() => {
    if (search === NO_STATE || shown === NO_PAGE || searchableOf(catalog, shown) === "none")
      return { hits: [], current: "none" }
    const found = hitsIn(catalog, [shown], search.query, "page", page)
    if (found === "bad-pattern") return { hits: [], current: "none" }
    const hits = found[0]?.hits ?? []
    // 原文が変わって当たりでなくなった今の当たりは光らせない
    const cur = liveCurrent(found, search.current)
    return {
      hits,
      current: cur !== "none" && cur.page === page ? { piece: cur.piece, start: cur.start, end: cur.end } : "none",
    }
  }, [catalog, shown, search, page])
}

// 検索ダイアログを閉じたとき、ページ page の今の当たりを pick に渡す（閉じるたびに 1 回）
export function useSearchPick(page: string, pick: (hit: PieceHit) => void): void {
  const picked = usePluginState(kit, SEARCH_PICK_STATE)
  const seen = useRef(picked === NO_STATE ? 0 : picked.n)
  const call = useRef(pick)
  call.current = pick
  useEffect(() => {
    if (picked === NO_STATE || picked.n === seen.current) return
    seen.current = picked.n
    if (picked.page === page) call.current({ piece: picked.piece, start: picked.start, end: picked.end })
  }, [picked, page])
}

// 物の光り方: 今の当たりのある物・そのほかの当たりのある物・当たりの無い物
export type SearchLit = "current" | "hit" | "none"

// 当たりを物ごとに光らせるプレゼンテーション（SearchableDef の byOwner）のビューの部品: ページ page の物 owner（形・節・行・線など）の光り方を返す関数。
// 光らせるだけで、寄せと選びは base の検索が行う
export function useSearchLit(page: string): (owner: string) => SearchLit {
  const found = useSearchHits(page)
  const hits = useMemo(() => new Set(found.hits.map(h => ownerOfPiece(h.piece))), [found.hits])
  const current = found.current === "none" ? "none" : ownerOfPiece(found.current.piece)
  return useCallback(
    (owner: string) => (owner === current ? "current" : hits.has(owner) ? "hit" : "none"),
    [current, hits],
  )
}

// 描いている場所のステージで検索ダイアログを開いているか。開いている間、物ごとに光らせるビューは選びの枠を出さない
// （当たりの光りと重なって、今の当たりより目立つため。閉じると今の当たりの物を選ぶので、開いている間の選びは見せなくてよい）
export function useSearchOpen(): boolean {
  return usePluginState(kit, SEARCH_STATE) !== NO_STATE
}
