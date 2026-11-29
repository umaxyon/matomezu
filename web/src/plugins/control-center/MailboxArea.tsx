// コントロールセンターの郵便箱の画面（スロット content-areas に置く）: 題の帯と最大化ボタンの下に、郵便箱（base の MailboxView）を描く。背景はプロジェクトの領域と同じ奥の面。
// 最大化している間は、画面いっぱいを使うと名乗る（見えている間だけ数えられる）
import { useMessages, usePluginState, useSetPluginState } from "../../plugin-api/ui"
import { MailboxView, Panel, TitledArea, useControlCenterMaximize } from "../base/ui"
import { MAILBOX_MAXIMIZED } from "./control-center"
import { kit } from "./kit"
import styles from "./MailboxArea.module.css"

export function MailboxArea() {
  const t = useMessages(kit)
  const maximized = usePluginState(kit, MAILBOX_MAXIMIZED) === true
  const setMaximized = useSetPluginState(kit, MAILBOX_MAXIMIZED)
  useControlCenterMaximize(maximized)
  return (
    <Panel recess>
      <TitledArea
        className={styles.area}
        title={t("Mailbox")}
        maximized={maximized}
        onToggleMaximize={() => setMaximized(!maximized)}
      >
        <MailboxView className={styles.mailbox} />
      </TitledArea>
    </Panel>
  )
}
