// 鳥の形のビュー: 鳥の絵を上の真ん中に、キャプションをすぐ下に描く
import type { ItemProps } from "../../../plugin-api"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { BirdStill, CaptionedFigure } from "../../base/ui"
import { type BIRD_SHAPE, birdLayout } from "./bird"

export function BirdShapeView({ props, size }: ItemViewProps<ItemProps<typeof BIRD_SHAPE.id>>) {
  const { figure, lines, align } = birdLayout(props, size.w)
  return (
    <CaptionedFigure lines={lines} align={align}>
      <BirdStill bird={props.bird} palette={props.palette} facing={props.facing ?? "front"} size={figure} />
    </CaptionedFigure>
  )
}
