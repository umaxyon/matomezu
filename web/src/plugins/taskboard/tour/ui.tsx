// 使い方のツアー「チケット」の、チケット番号の絵: ツアー用のチケットの番号（例 S02#A-0004）の部分ごとに、下へ線を引いて名前を添える
import { NO_RECORD } from "../../../plugin-api"
import { useMessages, useRecord } from "../../../plugin-api/ui"
import { NO_TOUR_DATA } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { STORY, storyLabel } from "../story"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"
import { TICKET_NUMBER_PICTURE } from "."
import styles from "./TicketNumberPicture.module.css"
import { useTourProjectMade } from "./useTourProject"

function TicketNumberPicture() {
  const made = useTourProjectMade()
  return made === NO_TOUR_DATA ? null : (
    <NumberParts project={made.project} story={made.story} ticket={made.props.ticket} />
  )
}

function NumberParts(ids: { project: string; story: string; ticket: string }) {
  const t = useMessages(kit)
  const project = useRecord(PROJECT.id, ids.project)
  const story = useRecord(STORY.id, ids.story)
  const ticket = useRecord(TICKET.id, ids.ticket)
  if (project === NO_RECORD || story === NO_RECORD || ticket === NO_RECORD) return null
  return (
    <div className={styles.parts} role="img" aria-label={t("Ticket number picture")}>
      <b>{storyLabel(project.storyPrefix, story.number)}</b>
      <b>#</b>
      <b>{project.prefix}</b>
      <b>{ticketLabel("", ticket.number)}</b>
      <i className={styles.storyLine} />
      <i className={styles.prefixLine} />
      <span className={styles.number}>{t("Ticket number picture: number")}</span>
      <span className={styles.prefix}>{t("Ticket number picture: prefix")}</span>
      <span className={styles.story}>{t("Story")}</span>
    </div>
  )
}

export const TICKET_NUMBER_PICTURES = { [TICKET_NUMBER_PICTURE.id]: <TicketNumberPicture /> }
