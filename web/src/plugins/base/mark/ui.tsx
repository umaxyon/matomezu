// マークの見た目のウィジェット: ブックのレイヤーに置き、開いているブックのマークをスタンドで出す
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { defineAnnotationIcon } from "../outbox/ui"
import { BirdFaceView } from "../participant/BirdFaceView"
import { useWorkrooms } from "../participant/hooks"
import { BOOK_LAYERS } from "../workspace/slots"
import { MARK, type MarkProps } from "."
import { MarkLayer } from "./MarkLayer"
import styles from "./MarkLayer.module.css"

export const MARK_LAYER = defineWidget({ id: kit.name("mark-layer"), slots: [BOOK_LAYERS], view: MarkLayer })

const LISTED_FACE = 20 // 送信トレイの行の鳥の顔の大きさ

// 送信トレイの行の絵: 送り先のワークルームの鳥の顔（ワークルームの記録がまだ無ければ点の大きさの空き）
export const MARK_ICON = defineAnnotationIcon({
  id: kit.name("mark-icon"),
  annotation: MARK.id,
  view: ({ annotation }) => <ListedFace workroom={(annotation.props as MarkProps).workroom} />,
})

function ListedFace({ workroom }: { workroom: string }) {
  const room = useWorkrooms().find(r => r.id === workroom)
  return (
    <span className={styles.listedFace}>
      {room && <BirdFaceView bird={room.bird} palette={room.palette} size={LISTED_FACE} />}
    </span>
  )
}
