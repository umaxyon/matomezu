// The curve being drawn, and the selected point of a placed curve. Stage plugin state: the slide layer writes it, commands read it.

import type { CurveJoin, PenPoint } from "./curve"
import { kit } from "./kit"

export interface CurveDraw {
  page: string
  points: PenPoint[]
  join: CurveJoin
}

export interface CurvePointPick {
  item: string
  index: number
  count: number
}

export const CURVE_DRAW = kit.definePluginStateOf<CurveDraw>()({ id: "curve-draw", scope: "stage" })
export const CURVE_POINT_PICK = kit.definePluginStateOf<CurvePointPick>()({ id: "curve-point-pick", scope: "stage" })
