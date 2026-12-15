// 履歴のボタン（ウィジェット history-buttons）: 元に戻す・やり直すを横に並べる。続けて押せるように、押してもフッタメニューは下げない。
// 元に戻すを出さない窓（ビジターの窓）では、どちらも描かない
import { useCommand } from "../../../ui/commands"
import { REDO, UNDO } from "../history"
import { useLandmarkRef } from "../landmark/landmarks"
import { UNDO_REDO_LANDMARK } from "../usage-tour/page-tour-landmarks"
import styles from "../utils/FooterMenuButtons.module.css"
import { MenuButton } from "./MenuButton"

export function HistoryButtons() {
  const landmark = useLandmarkRef<HTMLDivElement>(UNDO_REDO_LANDMARK.id)
  if (!useCommand(UNDO.id).shown) return null
  return (
    <div ref={landmark} className={styles.buttons}>
      <MenuButton id={UNDO.id} keepsOpen />
      <MenuButton id={REDO.id} keepsOpen />
    </div>
  )
}
