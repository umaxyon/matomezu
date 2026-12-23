// ヘルプセンターの一覧の 1 行。システムフォルダへの入口なら、書庫の添え書きと開くボタンもここで描く。
import type { ReactNode } from "react"
import type { SystemFolderId } from "../../../core/catalog"
import { currentScreen } from "../../../core/window"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { DIALOG_CLOSE } from "../dialog-host"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { LIBRARY_SCREEN, LIBRARY_SYSTEM_FOLDER_OPEN } from "../library/screen"
import { usePutViewInside } from "../window/views-inside-hooks"
import styles from "./UsageTours.module.css"

type Row = { title: string; note: string; children: ReactNode; tour?: boolean }
type Folder = { title: string; systemFolder: SystemFolderId }

export function UsageTourRow(props: Row | Folder) {
  return "systemFolder" in props ? <FolderRow {...props} /> : <Entry {...props} />
}

function Entry(props: Row & { icon?: ReactNode }) {
  return (
    <li className={styles.row} data-tour={props.tour}>
      <div className={styles.label}>
        {props.icon}
        <span>
          {props.title}
          {props.note && <span className={styles.count}>{props.note}</span>}
        </span>
      </div>
      {props.children}
    </li>
  )
}

function FolderRow({ title, systemFolder }: Folder) {
  const t = useMessages(kit)
  const icon = useUiCatalog().systemFolderIcons.get(systemFolder)
  const close = useCommand(DIALOG_CLOSE.id)
  const open = useCommand(LIBRARY_SYSTEM_FOLDER_OPEN.id, { systemFolder })
  const current = useMatomezuState(s => currentScreen(s.window).def)
  const putInside = usePutViewInside(LIBRARY_SCREEN.id)
  if (!open.shown || !open.enabled) return null
  // コントロールセンターの中に書庫を出すときは、フォルダを選ぶ前に書庫に切り替える
  const show = () => {
    close.run()
    putInside(current)
    open.run({ systemFolder })
  }
  return (
    <Entry icon={icon} title={title} note={t("Library")}>
      <ActionButton onClick={show}>{t("Open")}</ActionButton>
    </Entry>
  )
}
