// 使い方のツアーのダイアログ: 先頭にほかのプラグインがスロット usage-tour-rows に置いた行、その下に、並びの番号の順に、使い方のツアーの題とスポットの数と［始める］を並べる。
// ［始める］はダイアログを閉じて、その場でツアーを始める（案内する画面は、スポットが窓に出す）
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { Slot } from "../../../ui/Slot"
import { useCatalog } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useMakesTourData, useStartTourValue } from "./start"
import { UsageTourRow } from "./UsageTourRow"
import styles from "./UsageTours.module.css"
import { isSceneTour, USAGE_TOUR_ROWS, usageToursOf, WITHOUT_TOUR_DATA } from "./usage-tour"

export function UsageToursDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const startTour = useStartTourValue()
  const makes = useMakesTourData()
  // ビジターの窓ではツアー用データを作らない。作らずに出せると名乗ったツアーだけを、そのまま出す。
  // 利用者の窓では、ツアー用データに作例が要るツアーは、そのツアーを名乗った作例があるときだけ作って出す（無ければ、作らずに出せる物だけをそのまま出す）
  const tours = usageToursOf(catalog).filter(
    tour =>
      makes(tour) ||
      (!isSceneTour(tour.data) && (tour.data.tourData === undefined || tour.data.visitors === WITHOUT_TOUR_DATA)),
  )
  const start = (id: string) => {
    onClose()
    startTour(id)
  }
  return (
    <Dialog title={t("Usage tours")} width={420} onClose={onClose}>
      <ul className={styles.list}>
        <Slot name={USAGE_TOUR_ROWS} props={{}} />
        {tours.map(tour => (
          <UsageTourRow
            key={tour.id}
            title={t(tour.title)}
            note={
              isSceneTour(tour.data)
                ? t("{count} scenes", { count: tour.data.scenes.length })
                : t("{count} spots", { count: tour.data.spots.length })
            }
          >
            <ActionButton onClick={() => start(tour.id)}>{t("Start the tour")}</ActionButton>
          </UsageTourRow>
        ))}
      </ul>
      {tours.length === 0 && <p>{t("No usage tours")}</p>}
    </Dialog>
  )
}
