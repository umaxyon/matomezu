// 印刷区画の区切りの線を見せる・隠すボタン（ウィジェット print-area-toggle。フッタメニューに置く）。可変ページで印刷区画が 2 つ以上あるときだけ出す
import { areaOf, NO_PAPER, NO_STAGE, paperOf } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useStage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { printAreaLines } from "../place/grow"
import styles from "../utils/FooterMenuButtons.module.css"
import { usePrintAreasHidden, useTogglePrintAreas } from "./print-areas"

export function PrintAreaToggle() {
  const t = useMessages(kit)
  const stage = useStage()
  const hidden = usePrintAreasHidden()
  const toggle = useTogglePrintAreas()
  if (stage === NO_STAGE) return null
  const paper = paperOf(stage)
  const area = areaOf(stage)
  if (paper === NO_PAPER || area === NO_PAPER || !printAreaLines(paper, area)) return null
  return (
    <button
      type="button"
      className={styles.item}
      aria-label={t("Print areas")}
      title={t("Print areas")}
      aria-pressed={!hidden}
      onClick={() => toggle()}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M12 4v16M3 12h18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />
      </svg>
    </button>
  )
}
