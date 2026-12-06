// ページタブのドラッグ（フック）: タブ（ページ一覧のページも）を掴んで並べ替える（base の usePointerDrag）。並びの向き axis は、タブの横（x）か、ページ一覧の縦（y）。落とす所を index で追い、離したらアクション page-move（バインダのタブなら binder-move、参照エントリのタブなら reference-move）を行う。
// タブの並びの外で離したら取り消す。並びが横にあふれていれば、端へ寄せている間スクロールする。始める前に page-move を行えるか問い、行えなければ始めない
import { type RefObject, useRef } from "react"
import { useAllowed, usePerform } from "../../../ui/view-hooks"
import { BINDER_MOVE } from "../pages/binders"
import { PAGE_MOVE } from "../pages/page-move"
import { REFERENCE_MOVE } from "../pages/references"
import { NO_VIEW_AREA, within } from "../utils"
import { NOT_DRAGGING, type PointerDrag, usePointerDrag } from "../utils/usePointerDrag"
import { dropIndex, wholeIndexOf } from "./tab-drop"

const OUTSIDE = 24 // タブの並びの外へ出たと見る px
const NO_BINDERS: ReadonlySet<string> = new Set()

// ドラッグ中の様子: 掴んだページ（かバインダ）、ポインタの位置（画面の座標）、掴んだ所のタブの左からの距離、落とす所の index（掴んだタブを除いて数える。並びの外なら null）
interface TabDrag {
  id: string
  x: number
  y: number
  grab: number
  index: number | null
}

// ids は見せる並び（隠しページを除いた並び）の id、whole は元の並びの id（アクションに渡す位置は、元の並びで数える）。
// binders は ids のうちバインダの id（ページタブの並びに出るバインダ）、references は参照エントリの id
export function useTabDrag(
  list: RefObject<HTMLElement | null>,
  ids: readonly string[],
  whole: readonly string[],
  axis: "x" | "y" = "x",
  binders: ReadonlySet<string> = NO_BINDERS,
  references: ReadonlySet<string> = NO_BINDERS,
) {
  const perform = usePerform()
  const movable = useAllowed(PAGE_MOVE.id).ok
  const slots = useRef(new Map<string, HTMLElement>())

  // ポインタの所で、落とす所を決める
  const indexAt = (d: PointerDrag<string>) => {
    const el = list.current
    if (!el) return null
    const others = [...slots.current].filter(([k]) => k !== d.key).map(([, e]) => e.getBoundingClientRect())
    return within(el.getBoundingClientRect(), d, OUTSIDE)
      ? dropIndex(
          others.map(r => (axis === "x" ? r.left + r.width / 2 : r.top + r.height / 2)),
          axis === "x" ? d.x : d.y,
        )
      : null
  }

  const pointer = usePointerDrag<string>(
    d => {
      const at = indexAt(d)
      if (at === null || at === ids.indexOf(d.key)) return
      const index = wholeIndexOf(whole, ids, d.key, at)
      if (binders.has(d.key)) perform(BINDER_MOVE.id, { binder: d.key, index })
      else if (references.has(d.key)) perform(REFERENCE_MOVE.id, { reference: d.key, index })
      else perform(PAGE_MOVE.id, { page: d.key, index })
    },
    {
      area: () => {
        const r = list.current?.getBoundingClientRect()
        return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : NO_VIEW_AREA
      },
      pan: (dx, dy) => {
        if (!list.current) return
        if (axis === "x") list.current.scrollLeft -= dx
        else list.current.scrollTop -= dy
      },
    },
  )
  const p = pointer.drag
  const drag: TabDrag | null =
    p === NOT_DRAGGING ? null : { id: p.key, x: p.x, y: p.y, grab: p.grab.x, index: indexAt(p) }

  return {
    drag,
    // 落とす所の線の位置（並びの中の左端（縦なら上端）の px。落とす所が無ければ null）
    bar: (() => {
      if (!drag || drag.index === null) return null
      const others = ids.filter(k => k !== drag.id).map(k => slots.current.get(k))
      const at = others[drag.index]
      const last = others.at(-1)
      if (axis === "x") {
        if (at) return at.offsetLeft - 1
        return last ? last.offsetLeft + last.offsetWidth + 1 : null
      }
      if (at) return at.offsetTop - 1
      return last ? last.offsetTop + last.offsetHeight + 1 : null
    })(),
    // タブの置き場所（slot）の要素を覚える
    slot: (id: string) => (el: HTMLElement | null) => {
      if (el) slots.current.set(id, el)
      else slots.current.delete(id)
    },
    // タブを掴む・動かす・離す（page-move を行えなければ掴めない）
    handlers: (id: string) => (movable ? pointer.handlers(id) : {}),
  }
}
