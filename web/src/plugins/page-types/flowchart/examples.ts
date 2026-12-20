// フローチャートの作例: 条件で道が分かれる手順（分岐）と、条件を満たすまで回る手順（繰り返し）。
// 始めと終わりは角の丸い形、手順は箱、分岐はひし形、繰り返しは台形と台形（逆）の対で挟む。線は矢印で流れの向きを見せる
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

const CENTER = 397 // A4 の縦の真ん中
const ROW = 50 // 手順の箱と台形の高さ
const ASK_W = 350 // ひし形の幅（一番長い言語の問いが 1 行に入る）
const LOOP_W = 296 // 台形の幅（一番長い言語の条件が 1 行に入る）

const terminal = (id: string, y: number, caption: string) => ({
  id,
  item: "@matomezu/shape:shape-rounded",
  x: CENTER - 72,
  y,
  w: 144,
  h: 45,
  props: { caption, captionAlign: "center" },
})
const step = (id: string, y: number, text: string, x = CENTER - 90) => ({
  id,
  item: "@matomezu/box:shape-box",
  x,
  y,
  w: 180,
  h: ROW,
  props: {},
  blocks: [{ id: `${id}-text`, text, align: "center" }],
})
const loopEdge = (id: string, item: string, y: number, caption: string) => ({
  id,
  item,
  x: CENTER - LOOP_W / 2,
  y,
  w: LOOP_W,
  h: ROW,
  props: { caption, captionAlign: "center", color: "#f7f7f7" },
})
const line = (id: string, from: string, to: string, caption?: string) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: caption === undefined ? { endHead: "arrow" } : { endHead: "arrow", caption },
})

// 分岐: 申請を受け、金額で承認する人が分かれ、どちらも済んで支払う
export const BRANCH_EXAMPLE: ExampleDef = {
  id: kit.name("branch"),
  usageTour: "@matomezu/base:mail-tour",
  title: kit.message("Branch"),
  whenToUse: kit.message("To show steps whose path splits on a condition"),
  aiDescription:
    "Steps whose path splits on a condition: rounded shapes start and end, boxes are the steps, and only a diamond asks the question; its arrowed lines (captioned Yes / No) lead to each path, which meet again at a later step.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "portrait",
    items: [
      terminal("start", 54, t(kit.message("Start"))),
      step("receive", 135, t(kit.message("Receive the request"))),
      {
        id: "ask",
        item: "@matomezu/shape:shape-diamond",
        x: CENTER - ASK_W / 2,
        y: 225,
        w: ASK_W,
        h: 90,
        props: { caption: t(kit.message("100,000 yen or more?")), captionAlign: "center" },
      },
      step("low", 369, t(kit.message("The section manager approves"))),
      step("high", 369, t(kit.message("The department manager approves")), 574),
      step("pay", 477, t(kit.message("Pay"))),
      terminal("end", 576, t(kit.message("End"))),
      line("l1", "start", "receive"),
      line("l2", "receive", "ask"),
      line("l3", "ask", "low", t(kit.message("No"))),
      line("l4", "ask", "high", t(kit.message("Yes"))),
      line("l5", "low", "pay"),
      line("l6", "high", "pay"),
      line("l7", "pay", "end"),
    ],
  }),
}

// 繰り返し: 下書きを書き、間違いが無くなるまで見直して直し、送る
export const LOOP_EXAMPLE: ExampleDef = {
  usageTour: "@matomezu/control-center:overview-tour",
  id: kit.name("loop"),
  title: kit.message("Loop"),
  whenToUse: kit.message("To show steps that repeat until a condition is met"),
  aiDescription:
    "Steps that repeat until a condition is met: a trapezoid captioned with the condition opens the loop and a reversed trapezoid closes it, with the repeated steps (boxes) between them; arrowed lines go straight down, with no line going back up.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "portrait",
    items: [
      terminal("start", 45, t(kit.message("Start"))),
      step("draft", 126, t(kit.message("Write the draft"))),
      loopEdge("open", "@matomezu/shape:shape-trapezoid", 212, t(kit.message("Until there are no mistakes"))),
      step("check", 299, t(kit.message("Check it"))),
      step("fix", 385, t(kit.message("Fix the mistakes found"))),
      loopEdge("close", "@matomezu/shape:shape-trapezoid-reversed", 472, ""),
      step("send", 558, t(kit.message("Send it"))),
      terminal("end", 644, t(kit.message("End"))),
      line("l1", "start", "draft"),
      line("l2", "draft", "open"),
      line("l3", "open", "check"),
      line("l4", "check", "fix"),
      line("l5", "fix", "close"),
      line("l6", "close", "send"),
      line("l7", "send", "end"),
    ],
  }),
}
