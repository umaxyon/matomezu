// スライドの作例: 要点を 3 つ並べる 1 枚
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

const text = (id: string, x: number, y: number, w: number, h: number, body: string, fontSize: number) => ({
  id,
  item: "@matomezu/slide:slide-text",
  x,
  y,
  w,
  h,
  props: { text: body, fontSize },
})
const card = (id: string, x: number) => ({
  id,
  item: "@matomezu/slide:slide-rectangle",
  x,
  y: 200,
  w: 360,
  h: 400,
  props: { fill: "#f2f5fb", stroke: "muted" },
})

// 要点を 3 つ: 題の下に、見出しと説明の箱を 3 つ横に並べる
export const THREE_POINTS_EXAMPLE: ExampleDef = {
  id: kit.name("three-points"),
  title: kit.message("Three points"),
  whenToUse: kit.message("To put a few key points side by side on one slide"),
  aiDescription:
    "One slide with a title and three boxes side by side, each with a bold heading and a short explanation: for a few key points of the same weight.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    const point = (n: number, heading: string, body: string) => [
      card(`card${n}`, 60 + n * 400),
      text(`point${n}`, 80 + n * 400, 230, 320, 340, `**${m(heading)}**\n\n${m(body)}`, 24),
    ]
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        text("title", 60, 60, 1160, 80, `**${m("Why we move to the new tool")}**`, 40),
        ...point(0, "Faster", "Reports take minutes, not a day"),
        ...point(1, "Cheaper", "One plan for the whole team"),
        ...point(2, "Safer", "Every change is kept and can be undone"),
      ],
    }
  },
}
