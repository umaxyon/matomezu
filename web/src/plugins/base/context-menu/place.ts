// 右クリックのメニューの置き場所: 測った大きさのメニューを、開く向きに置き、窓に収める
import type { Point, Size } from "../../../core/geom"
import type { MenuOpens } from "../../../store/context-menus"
import { fitInside } from "../utils/fit"

// 大きさ size のメニューを at から opens の向きに開く左上。down は at を左上に、up は at を左下にし、
// 窓 view からはみ出す分だけずらす（開く向きの空きが足りなくても縮めない。窓より高いメニューは、CSS が窓の高さで止める）
export function placeMenu(at: Point, opens: MenuOpens, size: Size, view: Size): Point {
  return fitInside(opens === "up" ? { x: at.x, y: at.y - size.h } : at, size, view)
}
