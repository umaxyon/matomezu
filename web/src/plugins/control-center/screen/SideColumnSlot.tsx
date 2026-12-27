// サイドカラムのウィジェットを、並びの順に描く。狭い窓でどちらのボタン（［メニュー］か［参加者］）で出すかを、ウィジェットの定義の compact-with-participants から包みに書く（出し分けは Screen.module.css）
import type { ComponentProps, ReactNode } from "react"
import { type Slot, useSlotWidgetIds, useUiCatalog } from "../../../plugin-api/ui"
import { COMPACT_WITH_PARTICIPANTS, SIDE_COLUMN } from "../slots"
import styles from "./Screen.module.css"

type Props = ComponentProps<typeof Slot<typeof SIDE_COLUMN>>["props"]

export function SideColumnSlot({ props }: { props: Props }) {
  const { widgets } = useUiCatalog()
  return useSlotWidgetIds(SIDE_COLUMN).map(id => {
    const widget = widgets.get(id)
    if (!widget) return null
    const View = widget.view as (props: Props) => ReactNode
    return (
      <div key={id} className={styles.side} data-side={widget[COMPACT_WITH_PARTICIPANTS] ? "people" : "menu"}>
        <View {...props} />
      </div>
    )
  })
}
