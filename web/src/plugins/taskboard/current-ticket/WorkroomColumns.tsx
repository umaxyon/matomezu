// ワークルームの枠の、情報の列の右に並べる 2 列: 現在のタスク（カレントチケットのプロジェクト・番号と名前・最新の履歴の行。線の下に、当てられているだけのチケットを薄い文字で 1 行ずつ）と、
// そのワークルームの履歴（チケットをまたいで、関わった行と問うたクエスチョンを新しい順に 30 件まで。チケット画面と同じ見せ方に、行ごとのチケットの番号を添える）。中身が無ければ「なし」
import { useMemo } from "react"
import { useMessages, useRecords, useSetPluginState } from "../../../plugin-api/ui"
import { ANSWER_SHEET } from "../../base"
import { EmojiText, OneLineText, useSheetPlaces } from "../../base/ui"
import { useBoardVisit } from "../board/useBoardVisit"
import { type By, byRoom, WORKROOM_SUBJECT } from "../by"
import { TargetIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"
import { HISTORY, newestFirst } from "../ticket-history"
import { SHEET_TO_OPEN } from "../ticket-screen"
import { placedSheetBubbles } from "../ticket-screen/sheets"
import { HistoryLine, TicketHistoryTimeline } from "../ticket-screen/TicketHistoryTimeline"
import { useOpenTicket } from "../ticket-screen/useOpenTicket"
import { laneNamesOf } from "../ticket-screen/view"
import { workroomTimeline } from "./frame-history"
import { useCurrentTickets } from "./useCurrentTickets"
import styles from "./WorkroomColumns.module.css"

export function WorkroomColumns({ workroom }: { workroom: string }) {
  const t = useMessages(kit)
  const { current, assigned } = useCurrentTickets(workroom)
  const names = useNames()
  const latest = useLatest(current?.ticket.id)
  return (
    <>
      <div className={styles.column} data-column="task">
        <span className={styles.heading}>{t("Current task")}</span>
        <div className={styles.scroll}>
          {current ? (
            <>
              <p className={styles.note}>
                {t("Project:")} <EmojiText text={current.project.name} />
              </p>
              <p className={styles.strong}>
                <EmojiText
                  text={`${ticketLabel(current.project.prefix, current.ticket.number)} ${current.ticket.name}`}
                />
              </p>
              <VisitButton workroom={workroom} ticket={current.ticket.id} project={current.project.id} />
              {latest ? (
                <p className={styles.note}>
                  <HistoryLine
                    lead={`${t("Latest")}:`}
                    row={latest}
                    workroomNames={names.workroomNames}
                    laneNames={names.laneNames}
                  />
                </p>
              ) : null}
            </>
          ) : (
            <p className={styles.note}>{t("None")}</p>
          )}
          {assigned.length > 0 ? (
            <div data-assigned>
              <hr className={styles.split} />
              <p className={styles.note}>{t("Assigned")}</p>
              {assigned.map(({ ticket, project }) => (
                <OneLineText
                  as="p"
                  key={ticket.id}
                  className={styles.assigned}
                  text={`${ticketLabel(project.prefix, ticket.number)} ${ticket.name}`}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className={styles.column} data-column="history">
        <span className={styles.heading}>{t("History")}</span>
        <div className={styles.scroll}>
          <WorkroomHistory workroom={workroom} names={names} />
        </div>
      </div>
    </>
  )
}

// ワークルームとレーンの名前（行が名指す物を名前で見せる）と、ワークルームの鳥
function useNames() {
  const workrooms = useRecords(WORKROOM_SUBJECT, { where: [] })
  const projects = useRecords(PROJECT.id, { where: [] })
  return useMemo(
    () => ({
      workroomNames: Object.fromEntries(workrooms.map(w => [w.id, w.name])),
      laneNames: laneNamesOf(projects),
      birdOf: (room: string): By | undefined => {
        const w = workrooms.find(r => r.id === room)
        return w ? byRoom(w) : undefined
      },
    }),
    [workrooms, projects],
  )
}

// チケット ticket の、いちばん新しい履歴の行
function useLatest(ticket: string | undefined) {
  const lines = useRecords(HISTORY.id, { where: [{ key: "ticket", eq: ticket ?? "" }] })
  return ticket === undefined ? undefined : newestFirst(lines)[0]
}

// そのワークルームの履歴: 番号を押すとそのチケットを、クエスチョンを押すとそのチケットを開いて右にクエスチョンを出す
function WorkroomHistory({ workroom, names }: { workroom: string; names: ReturnType<typeof useNames> }) {
  const t = useMessages(kit)
  const lines = useRecords(HISTORY.id, { where: [] })
  const tickets = useRecords(TICKET.id, { where: [] })
  const projects = useRecords(PROJECT.id, { where: [] })
  const sheets = useRecords(ANSWER_SHEET.id, { where: [{ key: "workroom", eq: workroom }] })
  const places = useSheetPlaces(sheets)
  const opener = useOpenTicket()
  const askSheet = useSetPluginState(kit, SHEET_TO_OPEN)
  const labelOf = useMemo(() => {
    const prefixes = new Map(projects.map(p => [p.id, p.prefix]))
    const labels = new Map(
      tickets.map(ticket => [ticket.id, ticketLabel(prefixes.get(ticket.project) ?? "", ticket.number)]),
    )
    return (ticket: string) => labels.get(ticket)
  }, [tickets, projects])
  const bubbles = useMemo(() => placedSheetBubbles(sheets, places), [sheets, places])
  const entries = workroomTimeline(workroom, lines, bubbles, ticket => labelOf(ticket) !== undefined)
  const open = (ticket: string) => {
    const way = opener.hit(ticket)
    if (way !== "opened") opener.here(ticket)
  }
  if (entries.length === 0) return <p className={styles.note}>{t("None")}</p>
  return (
    <TicketHistoryTimeline
      ticket=""
      entries={entries}
      openSheet={undefined}
      onOpenSheet={sheet => {
        const ticket = bubbles.find(b => b.sheet.id === sheet)?.ticket
        if (ticket === undefined) return
        askSheet({ ticket, sheet })
        open(ticket)
      }}
      workroomNames={names.workroomNames}
      laneNames={names.laneNames}
      birdOf={names.birdOf}
      tickets={{ labelOf, open }}
    />
  )
}

// ［ボードで見る］
function VisitButton({ workroom, ticket, project }: { workroom: string; ticket: string; project: string }) {
  const t = useMessages(kit)
  const board = useBoardVisit(workroom, ticket, project)
  return (
    <button type="button" className={styles.visit} disabled={!board.can} onClick={board.visit}>
      <TargetIcon />
      {t("Show on the board")}
    </button>
  )
}
