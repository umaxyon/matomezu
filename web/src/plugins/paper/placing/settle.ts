// 項目を変えたあとの形の整え: settle（@matomezu/paper:settle）を書いた形はそれに通す。
// 書いていない形は、データに持つ w・h を sizeOf の大きさに写す（大きさが項目から決まる形が、変えた項目に合う大きさになる。キャプションで行が増えたシェイプの高さなど）
import type { PlacedShape } from "../../../plugin-api"
import type { NO_SHAPE_DEF, shapeDefOf } from "../../base"
import { kit } from "../kit"

type ShapeDef = Exclude<ReturnType<typeof shapeDefOf>, typeof NO_SHAPE_DEF>

export function settledShape(def: ShapeDef, shape: PlacedShape, before: PlacedShape | undefined): PlacedShape {
  const settle = def[kit.name("settle")]
  if (settle) return settle(shape as never, before as never) as PlacedShape
  if (!def.sizeOf || (shape.w === undefined && shape.h === undefined)) return shape
  const size = def.sizeOf(shape as never)
  return {
    ...shape,
    ...(shape.w !== undefined && { w: size.w }),
    ...(shape.h !== undefined && { h: size.h }),
  }
}
