// ヘルプセンター: 先頭にほかのプラグインがスロット usage-tour-rows に置いた行、その下に、並びの番号の順に、使い方のツアーの題とスポットの数と［始める］を並べる。
// ［始める］はダイアログを閉じて、その場でツアーを始める（案内する画面は、スポットが窓に出す）
import type { ReactNode } from "react"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { Slot } from "../../../ui/Slot"
import { useCatalog } from "../../../ui/store-context"
import { frameStyle } from "../birds/BirdWalk"
import { useBirdSheet } from "../birds/use-bird-sheet"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useScreenRegionRef } from "../stand/anchor-context"
import { useMakesTourData, useStartTourValue } from "./start"
import { UsageTourRow } from "./UsageTourRow"
import styles from "./UsageTours.module.css"
import { isSceneTour, USAGE_TOUR_ROWS, usageToursOf, WITHOUT_TOUR_DATA } from "./usage-tour"

// 左のインコは右向き、右のフクロウは左向きのコマで題を挟む
function GuideBird({ bird }: { bird: "inko" | "fukurou" }) {
  const sheet = useBirdSheet(kit.name(`bird-kind-${bird}`))
  return (
    <span className={styles.bird} aria-hidden="true">
      {sheet && <span style={frameStyle(sheet.url, bird === "inko" ? 6 : 5, 58)} />}
    </span>
  )
}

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
    <Dialog title={t("Usage tours")} width={700} headless onClose={onClose}>
      <h2 className={styles.heading}>
        <GuideBird bird="inko" />
        <span>{t("Usage tours")}</span>
        <GuideBird bird="fukurou" />
      </h2>
      <TourList>
        <Slot name={USAGE_TOUR_ROWS} props={{}} />
        {tours.map(tour => (
          <UsageTourRow
            key={tour.id}
            tour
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
      </TourList>
      {tours.length === 0 && <p>{t("No usage tours")}</p>}
    </Dialog>
  )
}

// 使い方のツアーの並び（スクロールする画面区画。画面区画は、ダイアログの中で描く部品だけが名乗れる）
function TourList({ children }: { children: ReactNode }) {
  return (
    <ul ref={useScreenRegionRef(kit.name("usage-tours"))} className={styles.list}>
      {children}
    </ul>
  )
}
