// コントロールセンターの書庫の画面（スロット content-areas に置く）: 題の帯と最大化ボタンの下に、書庫（base の LibraryView）を描く。背景はプロジェクトの領域と同じ奥の面。
// 最大化している間は、画面いっぱいを使うと名乗る（見えている間だけ数えられる）
import { useMessages, usePluginState, useSetPluginState } from "../../plugin-api/ui"
import { LibraryView, Panel, TitledArea, useControlCenterMaximize } from "../base/ui"
import { LIBRARY_MAXIMIZED } from "./control-center"
import { kit } from "./kit"
import styles from "./LibraryArea.module.css"

export function LibraryArea() {
  const t = useMessages(kit)
  const maximized = usePluginState(kit, LIBRARY_MAXIMIZED) === true
  const setMaximized = useSetPluginState(kit, LIBRARY_MAXIMIZED)
  useControlCenterMaximize(maximized)
  return (
    <Panel recess>
      <TitledArea
        className={styles.area}
        title={t("Library")}
        maximized={maximized}
        onToggleMaximize={() => setMaximized(!maximized)}
      >
        <LibraryView className={styles.library} />
      </TitledArea>
    </Panel>
  )
}
