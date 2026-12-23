// 許可の問いのしおり（ウィジェット permission-bookmarks。スロット bookmarks に置く）: 画面で答えられる許可の問いのある参加者 1 人に 1 つずつ、しおりの置き場に渡す。
// 「?」を描き、押すと、その参加者のいちばん古い問いのダイアログを開く。画面か端末で答えて、答えられる問いが無くなると消える
import { useMemo } from "react"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { type Bookmark, useShowBookmarks } from "../bookmarks/ui"
import { kit } from "../kit"
import { useOpenDialogInRecentStage } from "../utils/open-dialog-in-recent-stage"
import { PERMISSION_ASK_DIALOG } from "./dialogs"
import styles from "./PermissionBookmarks.module.css"

export function PermissionBookmarks() {
  const t = useMessages(kit)
  const openDialog = useOpenDialogInRecentStage()
  const asks = useMatomezuState(s => s.permissionAsks)
  const bookmarks = useMemo(
    (): Bookmark[] =>
      asks
        .filter((ask, i) => asks.findIndex(a => a.participant === ask.participant) === i)
        .map(ask => ({
          key: ask.participant,
          at: ask.at,
          title: t("An AI asks for permission"),
          face: <span className={styles.face}>?</span>,
          tone: "warn",
          open: () => openDialog(PERMISSION_ASK_DIALOG.id, { ask: ask.id }),
        })),
    [asks, t, openDialog],
  )
  useShowBookmarks(bookmarks)
  return null
}
