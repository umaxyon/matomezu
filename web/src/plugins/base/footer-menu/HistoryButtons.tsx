// 履歴のボタン（ウィジェット history-buttons）: 元に戻す・やり直すを横に並べる。続けて押せるように、押してもフッタメニューは下げない。
// 元に戻すを出さない窓（ビジターの窓）では、どちらも描かない
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useUiCatalog } from "../../../ui/store-context"
import { REDO, UNDO } from "../history"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { UNDO_REDO_LANDMARK } from "../usage-tour/page-tour-landmarks"
import styles from "../utils/FooterMenuButtons.module.css"

export function HistoryButtons() {
  const landmark = useLandmarkRef<HTMLDivElement>(UNDO_REDO_LANDMARK.id)
  if (!useCommand(UNDO.id).shown) return null
  return (
    <div ref={landmark} className={styles.buttons}>
      <HistoryButton id={UNDO.id} />
      <HistoryButton id={REDO.id} />
    </div>
  )
}

function HistoryButton({ id }: { id: typeof UNDO.id | typeof REDO.id }) {
  const command = useCommand(id)
  const icon = useUiCatalog().commandIcons.get(id)
  const t = useMessages(kit)
  return (
    <button
      type="button"
      className={styles.item}
      aria-label={t(command.title)}
      disabled={!command.enabled}
      onClick={() => command.run()}
    >
      {icon ?? t(command.title)}
    </button>
  )
}
