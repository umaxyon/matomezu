// シーケンス図のミニマップの絵: 名前の箱・縦の線・矢印・囲み・処理バー・補足を、並べたとおりに線と四角で描く（紙の座標）
import type { CoreCatalog, ItemPage, Rect } from "../../../plugin-api"
import type { GrowSides, MinimapMark, NO_GROW, SettingReader } from "../../base"
import { BAR_SHIFT, BAR_W } from "./activation"
import { laidPage } from "./layout"

export function sequenceMinimap(
  catalog: CoreCatalog,
  page: ItemPage,
  on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW },
): MinimapMark[] {
  const laid = laidPage(catalog, page, on)
  if (!laid) return []
  const box = ({ x, y, w, h }: Rect): MinimapMark => ({ kind: "rect", x, y, w, h, rx: 2 })
  const line = (x1: number, y1: number, x2: number, y2: number): MinimapMark => ({
    kind: "polyline",
    points: [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ],
  })
  const cx = new Map(laid.heads.map(h => [h.id, h.cx]))
  return [
    ...laid.heads.map(h => line(h.cx, h.y + h.h, h.cx, laid.bottom)),
    ...laid.blocks.flatMap(b => {
      const [right, bottom] = [b.x + b.w, b.y + b.h]
      return [
        line(b.x, b.y, right, b.y),
        line(right, b.y, right, bottom),
        line(right, bottom, b.x, bottom),
        line(b.x, bottom, b.x, b.y),
      ]
    }),
    ...laid.bars.map(b =>
      box({
        x: (cx.get(b.lifeline) ?? 0) - BAR_W / 2 + b.level * BAR_SHIFT,
        y: b.top,
        w: BAR_W,
        h: b.bottom - b.top,
      }),
    ),
    ...laid.arrows.map(a => line(a.x1, a.y, a.x2, a.y)),
    ...laid.remarks.map(box),
    ...laid.heads.map(box),
  ]
}
