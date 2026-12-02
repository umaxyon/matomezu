// コントロールセンターの、最大化できる画面（スロット content-areas に置く）: 題の帯と最大化ボタンの下に、中身（base のビュー）を描く。背景はプロジェクトの領域と同じ奥の面。
// 最大化している間は、画面いっぱいを使うと名乗る（見えている間だけ数えられる）。書庫の画面（LibraryArea）と郵便箱の画面（MailboxArea）
import type { ReactNode } from "react"
import { useMessages, usePluginState, useSetPluginState } from "../../../plugin-api/ui"
import { LibraryView, MailboxView, Panel, TitledArea, useControlCenterMaximize } from "../../base/ui"
import { LIBRARY_MAXIMIZED, MAILBOX_MAXIMIZED } from "../control-center"
import { kit } from "../kit"
import styles from "./MaximizableArea.module.css"

function MaximizableArea({
  title,
  maximizedState,
  children,
}: {
  title: "Library" | "Mailbox"
  maximizedState: typeof LIBRARY_MAXIMIZED | typeof MAILBOX_MAXIMIZED
  children: ReactNode
}) {
  const t = useMessages(kit)
  const maximized = usePluginState(kit, maximizedState) === true
  const setMaximized = useSetPluginState(kit, maximizedState)
  useControlCenterMaximize(maximized)
  return (
    <Panel recess>
      <TitledArea
        className={styles.area}
        title={t(title)}
        maximized={maximized}
        onToggleMaximize={() => setMaximized(!maximized)}
      >
        {children}
      </TitledArea>
    </Panel>
  )
}

export function LibraryArea() {
  return (
    <MaximizableArea title="Library" maximizedState={LIBRARY_MAXIMIZED}>
      <LibraryView className={styles.content} />
    </MaximizableArea>
  )
}

export function MailboxArea() {
  return (
    <MaximizableArea title="Mailbox" maximizedState={MAILBOX_MAXIMIZED}>
      <MailboxView className={`${styles.content} ${styles.fill}`} />
    </MaximizableArea>
  )
}
