// 自動の判定の断りのしおり（ウィジェット tool-denied-bookmarks。スロット bookmarks に置く）: 断られて止まっている参加者 1 人に 1 つずつ、しおりの置き場に渡す。
// 「!」を描き、押すと、断りのダイアログを開く。参加者が止まっていなくなると消える
import { useMemo } from "react"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { type Bookmark, useShowBookmarks } from "../bookmarks/ui"
import { kit } from "../kit"
import { useOpenDialogInRecentStage } from "../utils/open-dialog-in-recent-stage"
import { TOOL_DENIED_DIALOG } from "./dialogs"
import styles from "./PermissionBookmarks.module.css"

export function ToolDeniedBookmarks() {
  const t = useMessages(kit)
  const openDialog = useOpenDialogInRecentStage()
  const denials = useMatomezuState(s => s.toolDenials)
  const bookmarks = useMemo(
    (): Bookmark[] =>
      denials.map(d => ({
        key: d.participant,
        at: d.at,
        title: t("An AI is stopped: auto mode refused it"),
        face: <span className={styles.face}>!</span>,
        tone: "warn",
        open: () => openDialog(TOOL_DENIED_DIALOG.id, { denial: d.id }),
      })),
    [denials, t, openDialog],
  )
  useShowBookmarks(bookmarks)
  return null
}
