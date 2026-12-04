// チケット履歴の一覧: 新しい順に、日ごとにまとめる。1 行は時刻・題のバッヂ・起きた事・書いた者の鳥。
// 起きた事は 1 行で … で切り、切れている行だけ文末に「開く」を出す（押すと折り返して全文にし、文末の「閉じる」で 1 行に戻す。開け閉めは見ている間だけ覚える）。
// ワーカーブックのクエスチョンのアンサーシートは、開いた時点の位置に、右端の問うた AI の鳥から出る吹き出しにして押せる（名前と様子。押すと onOpenSheet で右にクエスチョンが開く。
// 開いているシートの吹き出しは色を当てる）。左の縦の線と点で時間の流れを見せる。
// ワークルームの枠では、チケットをまたいで並べるので、行ごとに時刻のあとへチケットの番号（tickets。押すとそのチケットを開く）を添える
import { type ReactNode, useRef, useState } from "react"
import { useMessages, useSettings } from "../../../plugin-api/ui"
import { EmojiText, OneLineText } from "../../base/ui"
import type { By } from "../by"
import { kit } from "../kit"
import { LinkedText } from "./LinkedText"
import { SHEET_STATES, type SheetBubble, type TimelineEntry } from "./sheets"
import styles from "./TicketHistoryTimeline.module.css"
import { QuestionBadge, TopicBadge, useTopicName } from "./TopicBadge"
import { useClipped } from "./useClipped"
import { useTicketRefs } from "./useTicketRefs"
import { dayHeading, groupByDay, type HistoryRow, rowText, timeOf } from "./view"
import { WriterBird } from "./WriterBird"

export function TicketHistoryTimeline({
  ticket,
  entries,
  openSheet,
  onOpenSheet,
  workroomNames,
  laneNames,
  birdOf,
  tickets,
}: {
  ticket: string // 開いているチケットの id（文中の自分の番号は、押しても何もしない。枠ではどれでもない値）
  entries: readonly TimelineEntry[]
  workroomNames: Readonly<Record<string, string>> // ワークルームの id → 名前（行が名指すワークルームを名前で見せる）
  laneNames: Readonly<Record<string, string>> // レーンの id → 名前（起票・移動の行のレーン）
  openSheet: string | undefined // 右に開いているアンサーシートの id
  onOpenSheet: (sheet: string) => void
  birdOf: (workroom: string) => By | undefined // 問うたワークルームの鳥（ワークルームが無ければ undefined）
  tickets?: TicketLabels // 行ごとにチケットの番号を添えるとき
}) {
  const { lang } = useSettings()
  const refs = useTicketRefs(ticket)
  return (
    <ol className={styles.timeline}>
      {groupByDay(entries).map(d => (
        <li key={d.day} className={styles.day}>
          <div className={styles.date}>{dayHeading(d.day, lang)}</div>
          <ol className={styles.items}>
            {d.items.map(entry =>
              entry.kind === "row" ? (
                <Row
                  key={entry.id}
                  row={entry.row}
                  workroomNames={workroomNames}
                  laneNames={laneNames}
                  refs={refs}
                  label={tickets && <TicketLabel tickets={tickets} ticket={entry.row.ticket} />}
                />
              ) : (
                <SheetRow
                  key={entry.id}
                  bubble={entry.bubble}
                  open={openSheet === entry.id}
                  onOpen={() => onOpenSheet(entry.id)}
                  by={birdOf(entry.bubble.sheet.workroom)}
                  label={
                    tickets && entry.bubble.ticket && <TicketLabel tickets={tickets} ticket={entry.bubble.ticket} />
                  }
                />
              ),
            )}
          </ol>
        </li>
      ))}
    </ol>
  )
}

// アンサーシートの行: 時刻・「クエスチョン」のバッヂ・名前と様子の吹き出し・問うた AI の鳥
function SheetRow({
  bubble,
  open,
  onOpen,
  by,
  label,
}: {
  bubble: SheetBubble
  open: boolean
  onOpen: () => void
  by: By | undefined
  label?: ReactNode
}) {
  const t = useMessages(kit)
  const { sheet, title } = bubble
  return (
    <li className={styles.item}>
      <span className={styles.time}>{timeOf(sheet.openedAt)}</span>
      {label}
      <QuestionBadge />
      <button type="button" className={styles.bubble} aria-pressed={open} onClick={onOpen}>
        <OneLineText text={t("「{title}」 {state}", { title, state: t(SHEET_STATES[sheet.state]) })} />
      </button>
      {by && <WriterBird by={by} />}
    </li>
  )
}

function Row({
  row,
  workroomNames,
  laneNames,
  refs,
  label,
}: {
  row: HistoryRow
  workroomNames: Readonly<Record<string, string>>
  laneNames: Readonly<Record<string, string>>
  refs: ReturnType<typeof useTicketRefs>
  label?: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const { text, linked } = useRowText(row, workroomNames, laneNames)
  return (
    <li className={styles.item} data-expanded={expanded || undefined}>
      <span className={styles.time}>{timeOf(row.at)}</span>
      {label}
      <TopicBadge topic={row.topic} />
      <RowText
        text={text}
        expanded={expanded}
        onToggle={() => setExpanded(e => !e)}
        linked={linked ? refs : undefined}
      />
      <WriterBird by={row.by} />
    </li>
  )
}

// 行の起きた事: 閉じている間は 1 行で … で切り、切れていれば右に「開く」。開いている間は折り返して全文にし、文末に「閉じる」。linked があれば文中のチケットの番号をリンクにする
function RowText({
  text,
  expanded,
  onToggle,
  linked,
}: {
  text: string
  expanded: boolean
  onToggle: () => void
  linked: ReturnType<typeof useTicketRefs> | undefined
}) {
  const t = useMessages(kit)
  const ref = useRef<HTMLSpanElement>(null)
  const clipped = useClipped(ref, text, expanded)
  const toggle = (expanded || clipped) && (
    <button type="button" className={styles.toggle} aria-expanded={expanded} onClick={onToggle}>
      {expanded ? t("Close the line") : t("Open the line")}
    </button>
  )
  return (
    <>
      <span ref={ref} className={expanded ? styles.full : styles.clip}>
        {linked ? <LinkedText text={text} find={linked.find} open={linked.open} /> : <EmojiText text={text} />}
        {expanded && toggle}
      </span>
      {!expanded && toggle}
    </>
  )
}

// 行に添えるチケットの番号: チケットの id → 番号（無いチケットは undefined）と、押したときに開く関数
export interface TicketLabels {
  labelOf: (ticket: string) => string | undefined
  open: (ticket: string) => void
}

function TicketLabel({ tickets, ticket }: { tickets: TicketLabels; ticket: string }) {
  const label = tickets.labelOf(ticket)
  return label ? (
    <button type="button" className={styles.ticket} onClick={() => tickets.open(ticket)}>
      {label}
    </button>
  ) : null
}

// 行の起きた事の文（ワークルームとレーンは名前で。消したワークルーム・名前の無いレーンは決まった言い方）
function useRowText(
  row: HistoryRow,
  workroomNames: Readonly<Record<string, string>>,
  laneNames: Readonly<Record<string, string>>,
) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const topicName = useTopicName(row.topic)
  return rowText(row, {
    t,
    lang,
    workroom: id => workroomNames[id] ?? t("Removed workroom"),
    lane: id => laneNames[id] ?? t("Unsorted"),
    topicName,
  })
}

// 1 行だけの見せ方（ワークルームの枠の「最新」）: 頭の字 lead・題のバッヂと、1 行で切った起きた事
export function HistoryLine({
  lead,
  row,
  workroomNames,
  laneNames,
}: {
  lead: ReactNode
  row: HistoryRow
  workroomNames: Readonly<Record<string, string>>
  laneNames: Readonly<Record<string, string>>
}) {
  const { text } = useRowText(row, workroomNames, laneNames)
  return (
    <span className={styles.line}>
      <span className={styles.lead}>{lead}</span>
      <TopicBadge topic={row.topic} />
      <OneLineText text={text} />
    </span>
  )
}
