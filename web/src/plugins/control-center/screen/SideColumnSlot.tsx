// サイドカラムのウィジェットを、並びの順に描く。狭い窓でどちらのボタン（［メニュー］か［参加者］）で出すかを、ウィジェットの定義の narrow-with-participants から決め、
// 包みに書く（出し分けは Screen.module.css）。隠れている側は押せなくし、ウィジェットにも自分が隠れているかを渡す
import type { ComponentProps, ReactNode } from "react"
import { type Slot, useSlotWidgetIds, useUiCatalog } from "../../../plugin-api/ui"
import { NARROW_WITH_PARTICIPANTS, SIDE_COLUMN } from "../slots"
import styles from "./Screen.module.css"

type Props = ComponentProps<typeof Slot<typeof SIDE_COLUMN>>["props"]

export function SideColumnSlot({
  picked,
  menuHidden,
  peopleHidden,
}: {
  picked: Props["picked"]
  menuHidden: boolean
  peopleHidden: boolean
}) {
  const { widgets } = useUiCatalog()
  return useSlotWidgetIds(SIDE_COLUMN).map(id => {
    const widget = widgets.get(id)
    if (!widget) return null
    const View = widget.view as (props: Props) => ReactNode
    const withParticipants = widget[NARROW_WITH_PARTICIPANTS] === true
    const hidden = withParticipants ? peopleHidden : menuHidden
    return (
      <div key={id} className={styles.side} data-side={withParticipants ? "people" : "menu"} inert={hidden}>
        <View picked={picked} hidden={hidden} />
      </div>
    )
  })
}
