// 後から届く中身を待つ所に置く、灰色の面と「読み込み中…」
import { useMessages } from "../../../ui/i18n"
import styles from "./LoadingArea.module.css"
import { UTILS_TEXT } from "./messages"

export function LoadingArea() {
  const t = useMessages(UTILS_TEXT)
  return (
    <p className={styles.loading} role="status">
      {t("Loading")}
    </p>
  )
}
