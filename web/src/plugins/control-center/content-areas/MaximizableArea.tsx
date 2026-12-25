// コントロールセンターの、最大化できる画面（スロット content-areas に置く）: 題の帯と最大化ボタンの下に、中身（base のビュー）を描く。背景はプロジェクトの領域と同じ奥の面。
// 最大化している間は、画面いっぱいを使うと名乗る（見えている間だけ数えられる）。書庫の画面（LibraryArea）・郵便箱の画面（MailboxArea）・実行ログの画面（DeveloperLogArea）
import { type ReactNode, useContext } from "react"
import { useMessages, usePluginState, useSetPluginState } from "../../../plugin-api/ui"
import { DeveloperLogView, LibraryView, MailboxView, Panel, TitledArea, useControlCenterMaximize } from "../../base/ui"
import { DEVELOPER_LOG_MAXIMIZED, LIBRARY_MAXIMIZED, MAILBOX_MAXIMIZED } from "../control-center"
import { kit } from "../kit"
import { Compact } from "../screen/compact"
import styles from "./MaximizableArea.module.css"

function MaximizableArea({
  title,
  maximizedState,
  children,
}: {
  title: "Library" | "Mailbox" | "Execution log"
  maximizedState: typeof DEVELOPER_LOG_MAXIMIZED | typeof LIBRARY_MAXIMIZED | typeof MAILBOX_MAXIMIZED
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
  const compact = useContext(Compact)
  return (
    <MaximizableArea title="Mailbox" maximizedState={MAILBOX_MAXIMIZED}>
      <MailboxView onRead={compact?.close} className={`${styles.content} ${styles.fill}`} />
    </MaximizableArea>
  )
}

export function DeveloperLogArea() {
  return (
    <MaximizableArea title="Execution log" maximizedState={DEVELOPER_LOG_MAXIMIZED}>
      <DeveloperLogView className={`${styles.content} ${styles.fill}`} />
    </MaximizableArea>
  )
}
