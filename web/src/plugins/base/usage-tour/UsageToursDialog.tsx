// 使い方のツアーのダイアログ: 機能台帳に入った順に、使い方のツアーの題とスポットの数と［始める］を並べる。
// ［始める］はダイアログを閉じて、その場でツアーを始める（案内する画面は、スポットが窓に出す）
import type { MessageKey } from "../../../core/catalog"
import { enumValuesOf } from "../../../core/enum"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useStartUsageTour } from "../tour-run/hooks"
import type { ShownSpot } from "../tour-run/spot"
import styles from "./UsageTours.module.css"
import { USAGE_TOUR, type UsageSpot, type UsageTourData } from "./usage-tour"

export function UsageToursDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const startTour = useStartUsageTour()
  const tours = enumValuesOf(catalog, USAGE_TOUR.id).map(v => ({
    id: v.id,
    title: v.title,
    data: v.data as UsageTourData,
  }))
  const start = (id: string, data: UsageTourData) => {
    // 文は、値を足したプラグインの文言の鍵
    const say = (key: string) => t(key as MessageKey)
    const shown = (s: UsageSpot): ShownSpot => ({
      text: say(s.text),
      ...(s.landmark !== undefined ? { landmark: s.landmark } : {}),
      ...(s.view !== undefined ? { view: s.view } : {}),
      ...(s.picture !== undefined ? { picture: s.picture } : {}),
    })
    const spots = data.spots.map(shown)
    onClose()
    startTour(id, spots)
  }
  return (
    <Dialog title={t("Usage tours")} width={420} onClose={onClose}>
      {tours.length === 0 ? (
        <p>{t("No usage tours")}</p>
      ) : (
        <ul className={styles.list}>
          {tours.map(tour => (
            <li key={tour.id} className={styles.row}>
              <span>
                {t(tour.title)}{" "}
                <span className={styles.count}>{t("{count} spots", { count: tour.data.spots.length })}</span>
              </span>
              <ActionButton onClick={() => start(tour.id, tour.data)}>{t("Start the tour")}</ActionButton>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
