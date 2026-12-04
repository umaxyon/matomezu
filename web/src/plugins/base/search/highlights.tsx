// 検索の当たりを、ビューが光らせて見せる部品（見た目）: 開いているページの当たりと今の当たりを読むフック、閉じたときに今の当たりを受け取るフック
// （光らせるのは utils/highlight-ranges.ts の useHighlightRanges）。
// どこを光らせるか（原文の位置から描いた要素の Range を作る）は、描いたビューが決める（ほかのプラグインのビューの中には手を入れない）

import { useEffect, useMemo, useRef } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_PAGE } from "../../../core/stage"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { useCoreCatalog, usePageById } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useRevealHere } from "../stand/reveal-request"
import { hitsIn, liveCurrent, type PieceHit, searchableOf } from "./search"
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

// 当たりを物（形・節・行・線など、アンカーを付けて描いた物）ごとに光らせるビューの部品: ページ page の当たりのある物の id（検索単位の名前から ownerOf で引く）と、
// 今の当たりの物（無ければ none）。読むだけで、寄せも選びもしない（ページのビューの中の、物の一部を描くビュー〈線など〉が使う）
export function useSearchLit(
  page: string,
  ownerOf: (piece: string) => string,
): { hits: ReadonlySet<string>; current: string | "none"; at: string | "none" } {
  const found = useSearchHits(page)
  const of = useRef(ownerOf)
  of.current = ownerOf
  const hits = useMemo(() => new Set(found.hits.map(h => of.current(h.piece))), [found.hits])
  const current = found.current === "none" ? "none" : ownerOf(found.current.piece)
  const at = found.current === "none" ? "none" : `${found.current.piece}:${found.current.start}`
  return { hits, current, at }
}

// useSearchLit に加えて、今の当たりが替わったらその物を見える所へ寄せ、検索ダイアログを閉じたら今の当たりの物を pick に渡す。
// 1 つのページで呼ぶのは、ページを描くビューの 1 か所だけ（寄せと選びが重ならないように）
export function useSearchOwners(
  page: string,
  ownerOf: (piece: string) => string,
  pick: (owner: string) => void,
): { hits: ReadonlySet<string>; current: string | "none" } {
  const { hits, current, at } = useSearchLit(page, ownerOf)
  const reveal = useRevealHere()
  const of = useRef(ownerOf)
  of.current = ownerOf
  // biome-ignore lint/correctness/useExhaustiveDependencies: 今の当たりが替わったときだけ寄せる（描き直しでは動かさない）
  useEffect(() => {
    if (current !== "none") reveal([current])
  }, [at])
  useSearchPick(page, hit => pick(of.current(hit.piece)))
  return { hits, current }
}
