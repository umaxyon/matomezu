// 使い方のツアーのダイアログ: 機能台帳に入った順に、使い方のツアーの題とスポットの数と［始める］を並べる。
// ［始める］はダイアログを閉じて、その場でツアーを始める（案内する画面は、スポットが窓に出す）。ワーカーブックを開くスポットは、始めるときに開くブックを決める
import type { MessageKey } from "../../../core/catalog"
import { enumValuesOf } from "../../../core/enum"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { NO_WORKER_BOOK } from "../participant"
import { useReadFirstAiWorkerBook } from "../participant/hooks"
import { useStartTour } from "../tour-run/hooks"
import type { ShownSpot } from "../tour-run/spot"
import { BOOK_SCREEN } from "../window/slots"
import styles from "./UsageTours.module.css"
import { OPEN_WORKER_BOOK, USAGE_TOUR, type UsageSpot, type UsageTourData } from "./usage-tour"

export function UsageToursDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const startTour = useStartTour()
  const readWorkerBook = useReadFirstAiWorkerBook()
  const tours = enumValuesOf(catalog, USAGE_TOUR.id).map(v => ({
    id: v.id,
    title: v.title,
    data: v.data as UsageTourData,
  }))
  const start = (id: string, data: UsageTourData) => {
    // 文と絵の代わりの文は、値を足したプラグインの文言の鍵
    const say = (key: string) => t(key as MessageKey)
    const shown = (s: UsageSpot): ShownSpot => {
      if ("open" in s) {
        const found = s.open === OPEN_WORKER_BOOK ? readWorkerBook() : NO_WORKER_BOOK
        return found === NO_WORKER_BOOK
          ? { text: say(s.text), view: BOOK_SCREEN }
          : { text: say(s.text), book: found.book }
      }
      return {
        text: say(s.text),
        ...(s.landmark !== undefined ? { landmark: s.landmark } : {}),
        ...(s.view !== undefined ? { view: s.view } : {}),
        ...(s.image !== undefined ? { image: { ...s.image, alt: say(s.image.alt) } } : {}),
      }
    }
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
