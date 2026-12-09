// 形のミニマップの絵: 輪郭（outline.ts）を、置いた四角 rect の所に置いたもの（紙の座標）
import type { Rect } from "../../../plugin-api"
import { type MinimapMark, outlineMinimapMark } from "../../base"
import { SHAPE_RULES, type ShapeKind, SLANT } from "./outline"

// 形 kind を四角 rect に置いた絵。turned なら回した輪郭（回せる形だけ）
export function shapeMinimap(kind: ShapeKind, r: Rect, turned = false): MinimapMark[] {
  const rule = SHAPE_RULES[kind]
  const size = { w: r.w, h: r.h }
  const outline = turned && rule.turned ? rule.turned.outline(size) : rule.outline(size, SLANT)
  return [outlineMinimapMark(outline, r)]
}
