// 使い方のツアーのダイアログ: 機能台帳に入った順に、使い方のツアーの題とスポットの数と［始める］を並べる。
// ［始める］はダイアログを閉じて、その場でツアーを始める（案内する画面は、スポットが窓に出す）
import { isVisitor } from "../../../core/actor"
import type { MessageKey } from "../../../core/catalog"
import { enumValuesOf } from "../../../core/enum"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useActor, useCatalog } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { tourExamplesOf } from "../examples/examples"
import { kit } from "../kit"
import { type TourMade, useStartUsageTour } from "../tour-run/hooks"
import type { ShownSpot } from "../tour-run/spot"
import styles from "./UsageTours.module.css"
import {
  MadeBookSchema,
  MadeScreenSchema,
  USAGE_TOUR,
  type UsageSpot,
  type UsageTourData,
  WITHOUT_TOUR_DATA,
} from "./usage-tour"

// スポット s を見せる前に開く、ツアー用データのアクションが返した物 made の中のブックかスクリーン（無ければ undefined）
function openedOf(s: UsageSpot, made: TourMade): ShownSpot["opens"] {
  if (s.madeScreen !== undefined) return MadeScreenSchema.safeParse(made[s.madeScreen]).data
  const book = s.madeBook === undefined ? undefined : MadeBookSchema.safeParse(made[s.madeBook]).data
  return book && { book: book.book, ...(book.page === undefined ? {} : { page: book.page }) }
}

export function UsageToursDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const startTour = useStartUsageTour()
  const visitor = isVisitor(useActor())
  // ビジターの窓ではツアー用データを作らない。作らずに出せると名乗ったツアーだけを、そのまま出す。
  // 利用者の窓では、ツアー用データに作例が要るツアーは、そのツアーを名乗った作例があるときだけ作って出す（無ければ、作らずに出せる物だけをそのまま出す）
  const makes = (tour: { id: string; data: UsageTourData }) =>
    tour.data.tourData !== undefined &&
    !visitor &&
    (!tour.data.needsExamples || tourExamplesOf(catalog, tour.id).length > 0)
  const tours = enumValuesOf(catalog, USAGE_TOUR.id)
    .map(v => ({ id: v.id, title: v.title, data: v.data as UsageTourData }))
    .filter(tour => tour.data.tourData === undefined || makes(tour) || tour.data.visitors === WITHOUT_TOUR_DATA)
  const start = (id: string, data: UsageTourData) => {
    // 文は、値を足したプラグインの文言の鍵
    const say = (key: string) => t(key as MessageKey)
    const shown = (s: UsageSpot, made: TourMade): ShownSpot => {
      const opens = openedOf(s, made)
      const instead = s.picture !== undefined && s.madeBook !== undefined && !opens // 指す物のあるブックを作らなかったので、絵で見せる
      return {
        text: say(s.text),
        ...(s.landmark !== undefined && !instead ? { landmark: s.landmark } : {}),
        ...(s.view !== undefined ? { view: s.view } : {}),
        ...(opens ? { opens } : {}),
        ...(s.picture !== undefined && !opens ? { picture: s.picture } : {}),
      }
    }
    onClose()
    startTour(
      id,
      made => data.spots.map(s => shown(s, made)),
      undefined,
      data.tourData !== undefined && makes({ id, data }) ? { tour: id, actions: data.tourData } : undefined,
    )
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
