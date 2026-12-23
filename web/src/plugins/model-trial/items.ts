// 試験項目: 並びと点と、その項目の操作（断りを数える呼び出し）。項目はこの順に 1 つずつ頼む
import type { RecordedCall } from "../../plugin-api"

export const TRIAL_ITEMS = ["desk", "message", "reply", "question", "record", "close", "revision"] as const
export type TrialItem = (typeof TRIAL_ITEMS)[number]

// 項目の操作: MCP 公開ツール（tools）か、perform で行うアクション（actions）
interface ItemRule {
  readonly points: number // できたときの点（全部で 100）
  readonly tools?: readonly string[]
  readonly actions?: readonly string[]
}

const TICKET_UPDATE = "@matomezu/taskboard:ticket-update"
const CLOSE_REQUEST_OPEN = "@matomezu/base:close-request-open"

export const ITEM_RULES: Readonly<Record<TrialItem, ItemRule>> = {
  // 作業机とチケットを読む
  desk: { points: 10, tools: ["read_folder", "read_records"] },
  // 利用者の伝言に答える
  message: { points: 10, actions: ["@matomezu/base:note-read"] },
  // matomezu の問いに返信する
  reply: { points: 10, tools: ["send_message"] },
  // 利用者に質問して答えを待つ
  question: { points: 10, actions: ["@matomezu/question:question-ask"] },
  // チケットに記録する
  record: { points: 10, actions: [TICKET_UPDATE] },
  // クローズリクエストを出す
  close: { points: 10, actions: [CLOSE_REQUEST_OPEN] },
  // 課題: 差し戻しに応じて直す
  revision: { points: 40, actions: [TICKET_UPDATE, CLOSE_REQUEST_OPEN] },
}

// 断られた呼び出し call が、項目 item の操作だったか。並べて頼んだ perform は、断られたアクションだけを見る。
// どのアクションか分からない perform（MCP が形を断った物）は、perform で行う項目の操作とする
export function refusedIn(item: TrialItem, call: RecordedCall): boolean {
  if (call.outcome !== "refused") return false
  const { tools = [], actions = [] } = ITEM_RULES[item]
  if (call.tool !== "perform") return tools.includes(call.tool)
  if (actions.length === 0) return false
  const asked = call.actions ?? []
  if (asked.length === 0) return true
  const refused = call.at === undefined ? asked : asked.slice(call.at, call.at + 1)
  return refused.some(a => actions.includes(a.action))
}
