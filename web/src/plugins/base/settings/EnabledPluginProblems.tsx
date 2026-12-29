// 追加プラグインの行の概要の下に出す問題の行（描く所が止まった・読めない物のフォルダにある物［開く］・定義の一部が効いていない）と、読めない物のフォルダを開く関数
import { currentScreen } from "../../../core/window"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { DIALOG_CLOSE } from "../dialog-host"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { LIBRARY_SCREEN, LIBRARY_UNREADABLE_OPEN } from "../library/screen"
import { usePutViewInside } from "../window/views-inside-hooks"
import styles from "./EnabledPluginsSetting.module.css"
import type { Problem } from "./enabled-plugins"

// 読めない物のフォルダを開く（設定画面を閉じ、コントロールセンターなど、書庫の画面を中に描くスクリーンの上なら、その画面を出す値を入れてから。UnreadableNotice と同じ）
export function useOpenUnreadable(): () => void {
  const runOpen = useCommand(LIBRARY_UNREADABLE_OPEN.id).run
  const putInside = usePutViewInside(LIBRARY_SCREEN.id)
  const current = useMatomezuState(s => currentScreen(s.window).def)
  const closeDialog = useCommand(DIALOG_CLOSE.id).run
  // 設定画面は閉じてから開く（読めない物のフォルダが後ろに隠れない）
  return () => {
    closeDialog()
    putInside(current)
    runOpen()
  }
}

// 問題の行
export function ProblemLines({ problems, onOpen }: { problems: readonly Problem[]; onOpen: () => void }) {
  const t = useMessages(kit)
  return problems.map(problem => (
    <small key={problem.text} className={styles.problem}>
      {problem.text}
      {problem.open ? (
        <>
          {" "}
          <ActionButton onClick={onOpen}>{t("Open the unreadable folder from a plugin row")}</ActionButton>
        </>
      ) : null}
    </small>
  ))
}
