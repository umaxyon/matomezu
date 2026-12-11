// 行をドラッグしている間の、リストの行の並びのスクロール: ポインタの下のリストの、行の並びの上か下の端の帯へ寄せている間、
// その向きへスクロールし続ける（base の edgeScroller）
import { EDGES_WHOLE, edgeScroller, NO_SCROLLER } from "../../base/ui"

// ポインタ（画面の座標）の下のリストの、行の並びのスクロールする要素
function rowsUnder(x: number, y: number): HTMLElement | typeof NO_SCROLLER {
  const frame = document
    .elementsFromPoint(x, y)
    .map(el => el.closest("[data-list-frame]"))
    .find(Boolean)
  return frame?.querySelector<HTMLElement>("[data-list-rows]")?.parentElement ?? NO_SCROLLER
}

export const listEdgeScroller = () => edgeScroller(rowsUnder, EDGES_WHOLE)
