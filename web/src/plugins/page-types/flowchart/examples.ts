// フローチャートの作例: 条件で道が分かれる手順（分岐）と、条件を満たすまで回る手順（繰り返し）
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

// 繰り返し: 下書きを見直し、間違いがあれば直して見直しへ戻り、無ければ送る
export const LOOP_EXAMPLE: ExampleDef = {
  id: kit.name("loop"),
  title: kit.message("Loop"),
  whenToUse: kit.message("To show steps that repeat until a condition is met"),
  aiDescription:
    "Steps that repeat until a condition is met: a diamond asks whether to go round again, its Yes line leads to a step whose line goes back up to an earlier step, and its No line leads on.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "portrait",
    items: [
      rounded("draft", 287, 60, 220, t(kit.message("Write the draft"))),
      rounded("check", 287, 180, 220, t(kit.message("Check it"))),
      {
        id: "ask",
        item: "@matomezu/shape:shape-diamond",
        x: 267,
        y: 300,
        w: 260,
        h: 110,
        props: { caption: t(kit.message("Any mistakes?")) },
      },
      rounded("fix", 540, 325, 200, t(kit.message("Fix them"))),
      rounded("send", 287, 490, 220, t(kit.message("Send it"))),
      line("l1", "draft", "check"),
      line("l2", "check", "ask"),
      line("l3", "ask", "fix", t(kit.message("Yes"))),
      line("l4", "fix", "check"),
      line("l5", "ask", "send", t(kit.message("No"))),
    ],
  }),
}
