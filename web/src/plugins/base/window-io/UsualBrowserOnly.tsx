// 内蔵ブラウザの窓に出さない物の代わりに出す 1 行と［ふだんのブラウザで開く］（ふつうの窓では何も出さない）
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
      <span>{t("You can see this in your browser")}</span>
      <ActionButton onClick={onOpen}>{t("Open in your usual browser")}</ActionButton>
      {failed ? (
        <span role="alert" className={styles.failed}>
          {t("Could not open it. If matomezu has stopped, run “{command}” in a terminal", { command })}
        </span>
      ) : null}
    </div>
  )
}
