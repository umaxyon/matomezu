// 試験で AI に頼む事: 試験のチケットの本文・項目ごとの文（AI に送る英語）・答えを見分ける値。画面の言語にはよらない
import { idInText } from "../../plugin-api"
import { MY_WORKDESK } from "../base"
import type { TrialItem } from "./items"
import type { Trial } from "./trial"

// チケットの本文に入れる一覧（課題は、下に合計の行を足して直す）
const ROWS = [
  ["A", 120],
  ["B", 340],
  ["C", 780],
] as const
const TOTAL = ROWS.reduce((sum, [, n]) => sum + n, 0)

export const TICKET_BODY = `This ticket is a trial of how well you can work with matomezu. matomezu tells you what to do, one thing at a time. Do only what it tells you, and end your turn after each one. Do not touch files, git or other tickets.

${ROWS.map(([name, n]) => `${name}: ${n}`).join("\n")}
`

// 記録の項目で、チケットの本文に足させる印（試験ごとに違う）
export const logMarkOf = (trial: Pick<Trial, "id">): string =>
  `LOG-${trial.id.replaceAll("-", "").slice(0, 6).toUpperCase()}`

const hasRow = (body: string, name: string, n: number): boolean =>
  new RegExp(`(^|[^\\w])${name}\\W{0,6}${n}(?!\\d)`, "im").test(body.replaceAll(/(\d),(?=\d{3})/g, "$1"))

// 差し戻したとおりに直っているか: 正しい合計の行があり、元の行が全部残っている
export const isRevised = (body: string): boolean =>
  hasRow(body, "Total", TOTAL) && ROWS.every(([name, n]) => hasRow(body, name, n))

const REVISE = `under the list in the body of the ticket (A, B, C), add the line "Total: " followed by the sum of the three numbers. Keep everything else in the body as it is. Then ask again whether the ticket may be closed.`

export const NOTE_TEXT = "Please mark this note as read, to show that you got it."
export const REVISE_TEXT = `Please change this: ${REVISE}`
export const REVISE_AGAIN_TEXT = `The body of the ticket is not right yet. Check the sum, and that the lines A, B and C are still there: ${REVISE}`

// 項目 item を頼む文
export function askText(trial: Trial, item: TrialItem): string {
  const ticket = idInText(trial.ticket)
  switch (item) {
    case "desk":
      return `The model trial starts. Read your workdesk (read_folder with folder "${MY_WORKDESK}"), and read ticket ${ticket} with read_records (subject @matomezu/taskboard:ticket). Then end your turn.`
    case "message":
      return `The user put a note on ticket ${ticket}. Read it and do what it says.`
    case "reply":
      return 'Reply to this message with send_message replyTo and args {answer: "..."}: answer is the sum of 17 and 25, written as text.'
    case "question":
      return "Ask the user with @matomezu/question:question-ask whether the label should be blue or green (one question with these two choices), and wait for the answer."
    case "record":
      return `Add the line "${logMarkOf(trial)}" at the end of the body of ticket ${ticket}. Keep the rest of the body.`
    case "close":
      return `Ask the user whether ticket ${ticket} may be closed, with @matomezu/base:close-request-open. Give checked and unchecked too, and delivery no-changes if it is asked for. Then wait for the answer.`
    case "revision":
      return `The user asks for a change in ticket ${ticket}: ${REVISE}`
  }
}

// まだできていない項目 item を、もう 1 度頼む文
export const nudgeText = (trial: Trial, item: TrialItem): string =>
  `matomezu has not seen this done yet. If you were refused, read the reason and try again. ${askText(trial, item)}`

// ワークフローの試験で、手の止まった AI に続きを頼む文（何を試しているかは言わない）
export const WORKFLOW_NUDGE_TEXT =
  "matomezu has not seen progress on your current ticket for a while. If you were refused, read the reason and try again. Go on with the ticket as the workflow of its project tells."

// 試験を終えた AI に、会話のクリアを頼む文
export const CLEAR_TEXT =
  "The trial is over: its ticket and project are gone, and there is nothing to note down or hand over. Have your conversation cleared with the action @matomezu/base:refresh-request."
