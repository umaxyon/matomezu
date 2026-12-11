// 枠の変わった形の項目を、同じ書き込みで直す（定義の frame-follow。item-rules.ts の propsOnFrameChange）。
// 動かす・大きさを変える・回す・項目を変えるアクションと、ドラッグの途中の描き方が使う

import type { CoreCatalog, PlacedShape } from "../../../plugin-api"
import { NO_SIZE, slideScaleOf } from "../../base"
import { followsFrame, type PaperFrame, propsOnFrameChange } from "./item-rules"
import { rotationOf } from "./rect"

const NO_FRAME = "no-frame"
function frameOf(catalog: CoreCatalog, shape: PlacedShape): PaperFrame | typeof NO_FRAME {
  const size = slideScaleOf(catalog, shape)
  if (size === NO_SIZE) return NO_FRAME
  return { rect: { x: shape.x, y: shape.y, w: size.outer.w, h: size.outer.h }, rotation: rotationOf(shape) }
}

// before から after に変わった形（直す物が無ければ after をそのまま返す）
export function withFrameFollowed<S extends PlacedShape>(catalog: CoreCatalog, before: PlacedShape, after: S): S {
  if (!followsFrame(catalog, after.item)) return after
  const from = frameOf(catalog, before)
  const to = frameOf(catalog, after)
  if (from === NO_FRAME || to === NO_FRAME) return after
  const props = after.props as Readonly<Record<string, unknown>>
  const next = propsOnFrameChange(
    catalog,
    after.item,
    before.props as Readonly<Record<string, unknown>>,
    props,
    from,
    to,
  )
  return next === props ? after : { ...after, props: next }
}
