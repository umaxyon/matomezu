// 画面の上の量を、紙の上の量に直す

import type { Point } from "../../../core/geom"
import type { Stage } from "../../../core/stage"

// 画面の上で動いた量を、紙の上で動いた量に直す
export function toPaperDelta(stage: Pick<Stage, "zoom">, d: Point): Point {
  return { x: d.x / stage.zoom, y: d.y / stage.zoom }
}
