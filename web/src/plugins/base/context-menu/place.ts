// 右クリックのメニューの置き場所: 測った大きさのメニューを、開く向きに置き、窓に収める
import type { Point, Size } from "../../../core/geom"
import type { MenuOpens } from "../../../store/context-menus"
import { fitInside } from "../utils/fit"

// 上へ開くメニューの上端と窓の上端のあいだ
const TOP_GAP = 4
// 上へ開くとき、上の空きがこれより低ければ縮めず、窓に収まるよう下へずらす（数行も見せられない高さには縮めない）
const LEAST_HEIGHT = 96

// 大きさ size のメニューを at から opens の向きに開く左上と、縮める高さ（縮めないなら null）。
// 上へ開くときは、at を左下にし、上の空きに入らなければ空きの高さまで縮める（中はスクロールする）。
// 下へ開くとき（と、上の空きが LEAST_HEIGHT に足りないとき）は、窓 view からはみ出す分だけ戻し、窓より高ければ窓の高さまで縮める
export function placeMenu(at: Point, opens: MenuOpens, size: Size, view: Size): { at: Point; height: number | null } {
  const room = at.y - TOP_GAP
  if (opens === "up" && room >= LEAST_HEIGHT) {
    const height = size.h > room ? room : null
    const h = height ?? size.h
    return { at: fitInside({ x: at.x, y: at.y - h }, { w: size.w, h }, view), height }
  }
  const height = size.h > view.h ? view.h : null
  const h = height ?? size.h
  const from = opens === "up" ? { x: at.x, y: at.y - h } : at
  return { at: fitInside(from, { w: size.w, h }, view), height }
}
