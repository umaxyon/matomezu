// 内蔵ブラウザの窓が送れなくなったとき（タブの鍵が無効になった）に、窓の上に出す帯。中身は読めるままなので、画面は隠さずに下げる
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { usePaneSending } from "./hooks"
import styles from "./PaneLostBand.module.css"

export function PaneLostBand() {
  const t = useMessages(kit)
  if (usePaneSending() !== "lost") return null
  return (
    <div className={styles.band} role="alert">
      <strong>{t("This tab can no longer send")}</strong>
      <span>{t("Ask the AI to “{words}” to send again", { words: t("open matomezu beside the chat") })}</span>
    </div>
  )
}
