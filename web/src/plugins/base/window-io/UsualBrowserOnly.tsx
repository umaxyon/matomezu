// 内蔵ブラウザの窓では行えない操作の、押せないボタンに添える 1 行と［ふだんのブラウザで開く］（ふつうの窓では何も出さない）
import { useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useInPane, useMatomezuCommand, useOpenUsualBrowser } from "./hooks"
import styles from "./UsualBrowserOnly.module.css"

export function UsualBrowserOnly() {
  const t = useMessages(kit)
  const inPane = useInPane()
  const open = useOpenUsualBrowser()
  const command = `${useMatomezuCommand()} open`
  const [failed, setFailed] = useState(false)
  if (!inPane) return null
  const onOpen = () => {
    setFailed(false)
    open().catch(() => setFailed(true))
  }
  return (
    <div className={styles.row}>
      <span>{t("This is done in your usual browser")}</span>
      <ActionButton onClick={onOpen}>{t("Open in your usual browser")}</ActionButton>
      {failed ? (
        <span role="alert" className={styles.failed}>
          {t("Could not open it. Run “{command}” in a terminal", { command })}
        </span>
      ) : null}
    </div>
  )
}
