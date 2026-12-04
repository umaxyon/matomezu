// チケット履歴の行を組む純な関数と、行の形。チケットのアクション（ticket/actions・current-work/actions）が、操作の中で 1 回に 1 行を書くのに使う。
// チケットの定義（../ticket）を読まない葉のモジュール（ticket/actions から読むので、history.ts を通すと輪になる）
import { z } from "zod"
import type { PALETTE } from "../../../plugin-api"
import { BY, type By } from "../by"
import { kit } from "../kit"
import type { TICKET_HISTORY_MESSAGES } from "./messages"

export const HISTORY_SUBJECT = kit.name("ticket-history")

// 題の id（データに書く物）
export const TOPIC = {
  status: kit.name("topic-status"),
  plan: kit.name("topic-plan"),
  body: kit.name("topic-body"),
  complete: kit.name("topic-complete"),
  create: kit.name("topic-create"),
  start: kit.name("topic-start"),
  leave: kit.name("topic-leave"),
  move: kit.name("topic-move"),
  closeAsk: kit.name("topic-close-ask"),
} as const

// 題の表: 題の id → 描く色の役割と名前（文言のキー）。taskboard だけが持ち、ほかのプラグインは足せない。表に無い題の行は、色を付けず id の終わりを名前にする
export interface TopicLook {
  color: (typeof PALETTE)[number]
  name: keyof typeof TICKET_HISTORY_MESSAGES
}
export const TOPICS: Readonly<Record<string, TopicLook>> = {
  [TOPIC.status]: { color: "primary", name: "topic status" },
  [TOPIC.plan]: { color: "secondary", name: "topic plan" },
  [TOPIC.body]: { color: "muted", name: "topic body" },
  [TOPIC.complete]: { color: "success", name: "topic complete" },
  [TOPIC.create]: { color: "success", name: "topic create" },
  [TOPIC.start]: { color: "primary", name: "topic start" },
  [TOPIC.leave]: { color: "muted", name: "topic leave" },
  [TOPIC.move]: { color: "primary", name: "topic move" },
  [TOPIC.closeAsk]: { color: "success", name: "topic close ask" },
}

const IDS = z.array(z.string().min(1))
const LANES = z.strictObject({ from: z.string().min(1), to: z.string().min(1) })

// ワークルームとレーンは id で持ち、名前は見せる側が引く（消したワークルーム・レーンの id は書いたまま残り、読む側が扱う）
export const HISTORY_RECORD = z.strictObject({
  id: z.string().min(1),
  ticket: z.string().min(1),
  topic: z.string().min(1),
  text: z.string(), // 文を持たない題の行は空
  at: z.string(),
  by: BY,
  released: IDS.optional(), // 完了: 担当を外したワークルーム
  workroom: z.string().min(1).optional(), // 取りかかり・抜けた: 動いたワークルーム（利用者が選んだときも）
  unassigned: z.literal(true).optional(), // 抜けた: 担当からも外れた
  lane: z.string().min(1).optional(), // 起票: 置いたレーン
  lanes: LANES.optional(), // 取りかかり・移動: 移ったレーン
  assignees: IDS.optional(), // 起票: 担当
  added: IDS.optional(), // 取りかかり・移動: 担当に足したワークルーム
  removed: IDS.optional(), // 移動: 担当から外したワークルーム
})
export type HistoryRecord = z.output<typeof HISTORY_RECORD>

// 行を書く物（アクションの others の 1 件）
export type HistoryWrite = { subject: typeof HISTORY_SUBJECT; id: string; record: HistoryRecord }

type Base = { id: string; ticket: string; at: string; by: By }

const write = (base: Base, topic: string, extra: Partial<HistoryRecord>): HistoryWrite => ({
  subject: HISTORY_SUBJECT,
  id: base.id,
  record: { ...base, topic, text: "", ...extra },
})

const minus = (a: readonly string[], b: readonly string[]) => a.filter(x => !b.includes(x))

type Shape = { lane: string; assignees: readonly string[] }

// 起票の行
export const createRow = (base: Base, ticket: Shape): HistoryWrite =>
  write(base, TOPIC.create, {
    lane: ticket.lane,
    ...(ticket.assignees.length > 0 ? { assignees: [...ticket.assignees] } : {}),
  })

// 取りかかりの行: カレントワークが替わったか、レーンか担当が変わったときだけ（どれも変わらなければ null）
export function startRow(
  base: Base,
  workroom: string,
  switched: boolean,
  before: Shape,
  after: Shape,
): HistoryWrite | null {
  const added = minus(after.assignees, before.assignees)
  const moved = before.lane !== after.lane
  if (!switched && !moved && added.length === 0) return null
  return write(base, TOPIC.start, {
    workroom,
    ...(moved ? { lanes: { from: before.lane, to: after.lane } } : {}),
    ...(added.length > 0 ? { added } : {}),
  })
}

// 抜けたの行（抜けた・担当から外れたのどちらかがあれば書く）
export function leaveRow(base: Base, workroom: string, left: boolean, unassigned: boolean): HistoryWrite | null {
  if (!left && !unassigned) return null
  return write(base, TOPIC.leave, { workroom, ...(unassigned ? { unassigned: true as const } : {}) })
}

// 移動の行: レーンか担当が変わったときだけ（ほかの項目だけの変更は行にしない）
export function moveRow(base: Base, before: Shape, after: Shape): HistoryWrite | null {
  const added = minus(after.assignees, before.assignees)
  const removed = minus(before.assignees, after.assignees)
  const moved = before.lane !== after.lane
  if (!moved && added.length === 0 && removed.length === 0) return null
  return write(base, TOPIC.move, {
    ...(moved ? { lanes: { from: before.lane, to: after.lane } } : {}),
    ...(added.length > 0 ? { added } : {}),
    ...(removed.length > 0 ? { removed } : {}),
  })
}

// 閉じる頼みの行（頼んだワークルームの AI が書いた者）
export const closeAskRow = (base: Base, workroom: string): HistoryWrite => write(base, TOPIC.closeAsk, { workroom })

// 行が関わるワークルーム: 書いた AI と、行が名指すワークルーム（枠の履歴は、このどれかが自分の行を出す）
export function rowWorkrooms(row: HistoryRecord): string[] {
  const all = [
    ...(row.by.kind === "ai" ? [row.by.workroom.id] : []),
    ...(row.workroom ? [row.workroom] : []),
    ...(row.assignees ?? []),
    ...(row.added ?? []),
    ...(row.removed ?? []),
    ...(row.released ?? []),
  ]
  return [...new Set(all)]
}
