// ツアー郵便の、郵便箱の画面で選んだ郵便の下の行: ［ツアーで見る（n スポット）］でツアーを始める（何度でも見直せる）。
// 初めて終えたときだけ、終わり方を tour-report で残して、送った AI に知らせる。終えたあとは終わり方を添え、AI が取り下げたら押せなくする

import { useMessages } from "../../plugin-api/ui"
import { ActionButton, type MailActionsProps, useStartTour } from "../base/ui"
import { TOUR_REPORT } from "./actions"
import { kit } from "./kit"
import { tourMailOf } from "./mail"
import styles from "./Tour.module.css"

export function TourMailActions({ mail }: MailActionsProps) {
  const t = useMessages(kit)
  const start = useStartTour()
  const p = tourMailOf(mail.props)
  if (!p) return null
  const withdrawn = p.state === "withdrawn"
  const report = p.state === "offered" ? { action: TOUR_REPORT.id, record: mail.id } : undefined
  return (
    <>
      <ActionButton
        primary
        disabled={withdrawn}
        onClick={() => start(`${kit.name("tour")}:${mail.id}`, p.spots, report)}
      >
        {t("Take the tour ({count} spots)", { count: p.spots.length })}
      </ActionButton>
      {p.state !== "offered" && (
        <span className={styles.state}>
          {p.state === "finished"
            ? t("Watched to the end")
            : p.state === "stopped"
              ? t("Stopped at {seen} / {count}", { seen: p.seen ?? 1, count: p.spots.length })
              : t("The AI took this tour back")}
        </span>
      )}
    </>
  )
}
