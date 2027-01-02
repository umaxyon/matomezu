// 鳥の形のビュー: 鳥の絵を上の真ん中に、キャプションをすぐ下に描く
import type { ItemProps } from "../../../plugin-api"
import type { ItemViewProps } from "../../../plugin-api/ui"
import { artLayout } from "../../base"
import { BirdStill, FigureCaption } from "../../base/ui"
import styles from "./BirdShapeView.module.css"
import { type BIRD_SHAPE, BIRD_SIZE } from "./bird"

export function BirdShapeView({ props, size }: ItemViewProps<ItemProps<typeof BIRD_SHAPE.id>>) {
  const { figure, lines, align } = artLayout(BIRD_SIZE, props, size.w)
  return (
    <div className={styles.shape}>
      <BirdStill bird={props.bird} palette={props.palette} facing={props.facing ?? "front"} size={figure} />
      <FigureCaption lines={lines} align={align} />
    </div>
  )
}
