// フローチャートの作例: 条件で道が分かれる手順（分岐）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

const rounded = (id: string, x: number, y: number, w: number, caption: string) => ({
  id,
  item: "@matomezu/shape:shape-rounded",
  x,
  y,
  w,
  h: 60,
  props: { caption },
})
const line = (id: string, from: string, to: string, caption?: string) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: caption === undefined ? {} : { caption },
})

// 分岐: 申請を受け、金額で承認する人が分かれ、どちらも済んで終わる
export const BRANCH_EXAMPLE: ExampleDef = {
  id: kit.name("branch"),
  title: kit.message("Branch"),
  whenToUse: kit.message("To show steps whose path splits on a condition"),
  aiDescription:
    "Steps whose path splits on a condition: a diamond asks the question, and its lines (captioned Yes / No) lead to each path, which meet again.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "portrait",
    items: [
      rounded("start", 287, 60, 220, t(kit.message("Receive the request"))),
      {
        id: "ask",
        item: "@matomezu/shape:shape-diamond",
        x: 267,
        y: 180,
        w: 260,
        h: 110,
        props: { caption: t(kit.message("100,000 yen or more?")) },
      },
      rounded("low", 70, 370, 240, t(kit.message("The section manager approves"))),
      rounded("high", 484, 370, 240, t(kit.message("The department manager approves"))),
      rounded("end", 287, 520, 220, t(kit.message("Pay"))),
      line("l1", "start", "ask"),
      line("l2", "ask", "low", t(kit.message("No"))),
      line("l3", "ask", "high", t(kit.message("Yes"))),
      line("l4", "low", "end"),
      line("l5", "high", "end"),
    ],
  }),
}
