// プロジェクトのインポート（下見も）とエクスポートの進み具合: している事の文と % の 1 行と、その下の棒
import { useMessages } from "../../../plugin-api/ui"
import type { ArchiveProgress } from "../../base/ui"
import { kit } from "../kit"
import styles from "./ArchiveProgressBar.module.css"
import type { ARCHIVE_PROGRESS_MESSAGES } from "./messages"

const STEPS = {
  reading: "Checking the file",
  checking: "Checking before the import",
  writing: "Writing",
  exporting: "Exporting",
} as const satisfies Record<ArchiveProgress["step"], keyof typeof ARCHIVE_PROGRESS_MESSAGES>

export function ArchiveProgressBar({ progress }: { progress: ArchiveProgress }) {
  const t = useMessages(kit)
  const { step, percent } = progress
  return (
    <div className={styles.progress}>
      <div className={styles.line}>
        <span>{t(STEPS[step])}</span>
        <span className={styles.percent}>{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={t(STEPS[step])}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className={styles.bar}
      >
        <div className={styles.done} style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}
