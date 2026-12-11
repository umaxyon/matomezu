// 右プレスボタン 1 つ（道具のアイコンと同じ丸と色。UI マッピングの pickerMenu のコマンドを、右プレスメニューの輪の下側に並べる）

import type { Point } from "../../../core/geom"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import type { PickerMenuCommandId } from "../../../ui/layout"
import { useStoreActions, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { ICON } from "./layout"
import styles from "./ToolPickerView.module.css"

// 右プレスボタン 1 つ（道具のアイコンと同じ丸と色。押されている状態はコマンドの active、押せるかは enabled）。押すと右プレスメニューを閉じてからコマンドを行う
export function PickerButton(props: {
  id: PickerMenuCommandId
  slot: Point
  face: (el: HTMLSpanElement | null) => void
  onHover: (over: boolean) => void
}) {
  const t = useMessages(kit)
  const command = useCommand(props.id)
  const icon = useUiCatalog().commandIcons.get(props.id)
  const { closePicker } = useStoreActions()
  return (
    <button
      type="button"
      className={styles.button}
      data-menu-command={props.id}
      aria-label={t(command.title)}
      aria-pressed={command.active}
      disabled={!command.enabled}
      style={{ left: props.slot.x, top: props.slot.y, width: ICON, height: ICON }}
      onClick={() => {
        closePicker()
        command.run()
      }}
      onPointerMove={() => props.onHover(true)}
      onPointerLeave={() => props.onHover(false)}
    >
      <span ref={props.face} className={styles.face}>
        {icon ?? t(command.title)}
      </span>
    </button>
  )
}
