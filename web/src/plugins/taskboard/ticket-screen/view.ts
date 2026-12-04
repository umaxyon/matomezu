// チケットスクリーンと参加者リストのワークルームの枠が見せる物を、レコードから整える純粋な関数: 履歴の行（新しい順に）・行の起きた事の文・日ごとのまとめ。
// 日の区切りは時間帯で変わるので、時間帯を受け取る（無ければ使っている環境の時間帯）
import type { Ticket } from "../ticket"
import { type HistoryRecord, newestFirst, TOPIC, TOPICS } from "../ticket-history"

// 名前の並びを、言語 lang の言い方でつないだ文字
export const namesLine = (names: readonly string[], lang: string): string =>
  new Intl.ListFormat(lang, { type: "unit", style: "narrow" }).format(names)

// 題 topic の色の役割（題の表の color）。表に無い題は undefined（色を付けない）
export const topicColor = (topic: string): string | undefined => TOPICS[topic]?.color

// 表に無い題の名前: 題の id の終わり
export const topicTail = (topic: string): string => topic.split(":").pop() ?? topic

export type HistoryRow = HistoryRecord

// レーンの id → 名前（プロジェクト projects の名前の付いたレーン。未分類は入れず、見せる側が「未分類」にする）
export const laneNamesOf = (projects: readonly { lanes: readonly { kind: string; id?: string; name?: string }[] }[]) =>
  Object.fromEntries(
    projects.flatMap(p => p.lanes.flatMap(l => (l.kind === "lane" && l.id && l.name ? [[l.id, l.name]] : []))),
  )

// チケット履歴の行（ticket のもの）を、新しい順（同じ時点は id の降順）に並べる
export const historyRows = (ticket: Ticket, lines: readonly HistoryRecord[]): HistoryRow[] =>
  newestFirst(lines.filter(l => l.ticket === ticket.id))

// 行の起きた事を文にするのに使う物: 文言（taskboard の文言のキーと、差し込む値）・ワークルームとレーンの名前
export interface RowLook {
  t: (key: RowMessage, values?: Record<string, string>) => string
  lang: string
  workroom: (id: string) => string // 消したワークルームは見せる側が決めた名前
  lane: (id: string) => string
  topicName: string
}
export type RowMessage =
  | "Filed this ticket"
  | "{lane}, assignees {names}"
  | "{lane}, no assignees"
  | "{name} started"
  | "{name} left"
  | "{name} left and was unassigned"
  | "{from} → {to}"
  | "assigned {names}"
  | "unassigned {names}"
  | "Asked whether it may be closed"
  | "Updated the body"
  | "{topic}: {names}"
  | "{a}, {b}"

// 行の起きた事の文と、文中のチケットの番号をリンクにするか（人や AI が書いた文の行だけ）
export function rowText(row: HistoryRow, look: RowLook): { text: string; linked: boolean } {
  const { t, lang } = look
  const names = (ids: readonly string[]) => namesLine(ids.map(look.workroom), lang)
  const join = (parts: readonly string[]) => parts.reduce((a, b) => t("{a}, {b}", { a, b }))
  const moves = () => [
    ...(row.lanes ? [t("{from} → {to}", { from: look.lane(row.lanes.from), to: look.lane(row.lanes.to) })] : []),
    ...(row.added?.length ? [t("assigned {names}", { names: names(row.added) })] : []),
    ...(row.removed?.length ? [t("unassigned {names}", { names: names(row.removed) })] : []),
  ]
  const own = (text: string) => ({ text, linked: false })
  switch (row.topic) {
    case TOPIC.create:
      if (row.lane === undefined) return own(t("Filed this ticket"))
      return own(
        row.assignees?.length
          ? t("{lane}, assignees {names}", { lane: look.lane(row.lane), names: names(row.assignees) })
          : t("{lane}, no assignees", { lane: look.lane(row.lane) }),
      )
    case TOPIC.start: {
      const who = t("{name} started", { name: look.workroom(row.workroom ?? "") })
      return own(join([who, ...moves()]))
    }
    case TOPIC.leave:
      return own(
        t(row.unassigned ? "{name} left and was unassigned" : "{name} left", {
          name: look.workroom(row.workroom ?? ""),
        }),
      )
    case TOPIC.move:
      return own(join(moves()))
    case TOPIC.closeAsk:
      return own(t("Asked whether it may be closed"))
    case TOPIC.body:
      return own(t("Updated the body"))
    case TOPIC.complete:
      return own(
        row.released?.length
          ? t("{topic}: {names}", { topic: look.topicName, names: names(row.released) })
          : look.topicName,
      )
    default:
      return row.text === "" ? own(look.topicName) : { text: row.text, linked: true }
  }
}

const parts = (at: string, timeZone: string | undefined, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, ...options }).format(new Date(at))

// 日の区切り（YYYY-MM-DD）と時刻（HH:MM）
const dayKey = (at: string, timeZone?: string): string =>
  parts(at, timeZone, { year: "numeric", month: "2-digit", day: "2-digit" })
export const timeOf = (at: string, timeZone?: string): string =>
  parts(at, timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

// 見せる日時（YYYY/MM/DD HH:MM）
export const whenOf = (at: string, timeZone?: string): string =>
  `${dayKey(at, timeZone).replaceAll("-", "/")} ${timeOf(at, timeZone)}`

// 日の見出し（11/12（木）など。言語 lang で整える）
export const dayHeading = (key: string, lang: string): string => {
  const [y = 0, m = 1, d = 1] = key.split("-").map(Number)
  return new Intl.DateTimeFormat(lang, { month: "numeric", day: "numeric", weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}

// 新しい順の物（at を持つ）を、日ごとにまとめる（並びはそのまま）
export function groupByDay<T extends { at: string }>(
  rows: readonly T[],
  timeZone?: string,
): { day: string; items: T[] }[] {
  const days: { day: string; items: T[] }[] = []
  for (const row of rows) {
    const day = dayKey(row.at, timeZone)
    const last = days[days.length - 1]
    if (last?.day === day) last.items.push(row)
    else days.push({ day, items: [row] })
  }
  return days
}
