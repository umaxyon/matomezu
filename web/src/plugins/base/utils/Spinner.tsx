// 待つ間に出す回る輪。label は読み上げる名前
import styles from "./Spinner.module.css"

export const Spinner = ({ label }: { label: string }) => (
  <span className={styles.spinner} role="status" aria-label={label} />
)
