// ワークルームの枠の、情報の列の右に並べる 2 列: 現在のタスク（カレントチケットのプロジェクト・番号と名前・最新の履歴の行。線の下に、当てられているだけのチケットを薄い文字で 1 行ずつ）と、
// そのワークルームの履歴（チケットをまたいで、関わった行と問うたクエスチョンを新しい順に 30 件まで。チケット画面と同じ見せ方に、行ごとのチケットの番号を添える）。中身が無ければ「なし」
import { useMemo } from "react"
import { useMessages, useRecords, useSetPluginState } from "../../../plugin-api/ui"
import { ANSWER_RECEIPT, ANSWER_SHEET } from "../../base"
import { EmojiText, OneLineText, useSheetQuestions } from "../../base/ui"
import { useBoardVisit } from "../board/useBoardVisit"
import { TargetIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"
import { HISTORY, newestFirst } from "../ticket-history"
import { SHEET_TO_OPEN } from "../ticket-screen"
import { sheetBubbles } from "../ticket-screen/sheets"
import { HistoryLine, TicketHistoryTimeline } from "../ticket-screen/TicketHistoryTimeline"
import { useOpenTicket } from "../ticket-screen/useOpenTicket"
import { useWorkroomNames } from "../ticket-screen/useWorkroomNames"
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
  const rooms = useWorkroomNames()
  const projects = useRecords(PROJECT.id, { where: [] })
  const laneNames = useMemo(() => laneNamesOf(projects), [projects])
  return { ...rooms, laneNames }
}

// チケット ticket の、いちばん新しい履歴の行
function useLatest(ticket: string | undefined) {
  const lines = useRecords(HISTORY.id, { where: [{ key: "ticket", eq: ticket ?? "" }] })
  return ticket === undefined ? undefined : newestFirst(lines)[0]
}

// そのワークルームの履歴: 番号を押すと［ボードで見る］と同じく、ボードでそのチケットカードにこのワークルームの鳥が立ち寄る。
// クエスチョンを押すとそのチケットを開いて右にクエスチョンを出す
function WorkroomHistory({ workroom, names }: { workroom: string; names: ReturnType<typeof useNames> }) {
  const t = useMessages(kit)
  const lines = useRecords(HISTORY.id, { where: [] })
  const tickets = useRecords(TICKET.id, { where: [] })
  const projects = useRecords(PROJECT.id, { where: [] })
  const sheets = useRecords(ANSWER_SHEET.id, { where: [{ key: "workroom", eq: workroom }] })
  const receipts = useRecords(ANSWER_RECEIPT.id, { where: [{ key: "workroom", eq: workroom }] })
  const asks = useMemo(() => [...sheets, ...receipts], [sheets, receipts])
  const questions = useSheetQuestions(asks)
  const opener = useOpenTicket()
  const askSheet = useSetPluginState(kit, SHEET_TO_OPEN)
  const found = useMemo(() => {
    const prefixes = new Map(projects.map(p => [p.id, p.prefix]))
    return new Map(
      tickets.map(ticket => [
        ticket.id,
        { label: ticketLabel(prefixes.get(ticket.project) ?? "", ticket.number), project: ticket.project },
      ]),
    )
  }, [tickets, projects])
  const bubbles = useMemo(() => sheetBubbles(sheets, receipts, questions), [sheets, receipts, questions])
  const entries = workroomTimeline(workroom, lines, bubbles, ticket => found.has(ticket))
  if (entries.length === 0) return <p className={styles.note}>{t("None")}</p>
  return (
    <TicketHistoryTimeline
      entries={entries}
      openSheet={undefined}
      onOpenSheet={sheet => {
        const ticket = bubbles.find(b => b.sheet.id === sheet)?.ticket
        if (ticket === undefined) return
        askSheet({ ticket, sheet })
        if (opener.hit(ticket) !== "opened") opener.here(ticket)
      }}
      workroomNames={names.workroomNames}
      laneNames={names.laneNames}
      birdOf={names.birdOf}
      labelOf={ticket => {
        const it = found.get(ticket)
        return it ? <VisitLabel workroom={workroom} ticket={ticket} project={it.project} label={it.label} /> : null
      }}
    />
  )
}

// 履歴の行のチケットの番号: 押すと［ボードで見る］と同じ
function VisitLabel({
  workroom,
  ticket,
  project,
  label,
}: {
  workroom: string
  ticket: string
  project: string
  label: string
}) {
  const board = useBoardVisit(workroom, ticket, project)
  return (
    <button type="button" className={styles.ticket} disabled={!board.can} onClick={board.visit}>
      {label}
    </button>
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
