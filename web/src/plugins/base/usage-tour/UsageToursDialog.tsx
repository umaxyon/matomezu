// 使い方のツアーの一覧のダイアログ: 機能台帳に入った順に、使い方のツアーの題とスポットの数と［始める］を並べる。
// 始める画面がカレントスクリーンでないツアーは押せず、どこで始められるかを 1 行出す。［始める］はダイアログを閉じて、その場でツアーを始める
import type { MessageKey } from "../../../core/catalog"
import { enumValuesOf } from "../../../core/enum"
import { currentScreen } from "../../../core/window"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useStartTour } from "../tour-run/hooks"
import type { TourSpot } from "../tour-run/spot"
import styles from "./UsageTours.module.css"
import { USAGE_TOUR, type UsageTourData } from "./usage-tour"

export function UsageToursDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const here = useMatomezuState(s => currentScreen(s.window).def)
  const startTour = useStartTour()
  const tours = enumValuesOf(catalog, USAGE_TOUR.id).map(v => ({
    id: v.id,
    title: v.title,
    data: v.data as UsageTourData,
  }))
  const start = (id: string, data: UsageTourData) => {
    const spots: TourSpot[] = data.spots.map(s => ({
      // 文は、値を足したプラグインの文言の鍵
      text: t(s.text as MessageKey),
      ...(s.landmark !== undefined ? { landmark: s.landmark } : {}),
    }))
    onClose()
    startTour(id, spots)
  }
  return (
    <Dialog title={t("Usage tours")} width={420} onClose={onClose}>
      {tours.length === 0 ? (
        <p>{t("No usage tours")}</p>
      ) : (
        <ul className={styles.list}>
          {tours.map(tour => {
            const startable = tour.data.screen === here
            const screen = catalog.screens.get(tour.data.screen)
            return (
              <li key={tour.id} className={styles.row} data-startable={startable}>
                <span className={styles.name}>
                  <span>
                    {t(tour.title)}{" "}
                    <span className={styles.count}>{t("{count} spots", { count: tour.data.spots.length })}</span>
                  </span>
                  {!startable && screen ? (
                    <span className={styles.where}>{t("Starts on the {screen}", { screen: t(screen.title) })}</span>
                  ) : null}
                </span>
                <ActionButton disabled={!startable} onClick={() => start(tour.id, tour.data)}>
                  {t("Start the tour")}
                </ActionButton>
              </li>
            )
          })}
        </ul>
      )}
    </Dialog>
  )
}
