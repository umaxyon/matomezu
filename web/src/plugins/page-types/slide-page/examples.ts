// スライドの作例: 要点を 3 つ並べる 1 枚と、手順を流れで見せる 1 枚
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

// 中身ごと拡大して描く形（シェイプと、中に文字を書く形）を置いたときの拡大率（タイプの slide.scaled と同じ）
const SCALE = 2.4

const text = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  body: string,
  fontSize: number,
  align?: "center",
) => ({
  id,
  item: "@matomezu/slide:slide-text",
  x,
  y,
  w,
  h,
  props: { text: body, fontSize, ...(align ? { align } : {}) },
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
// シェイプ（絵）: 置くときの幅 64 に拡大率をかけた幅（高さは絵から決まる）
const picture = (id: string, name: string, x: number, y: number) => ({
  id,
  item: `@matomezu/art:shape-${name}`,
  x,
  y,
  w: 64 * SCALE,
  scale: SCALE,
  props: { caption: "" },
})

// 要点を 3 つ: 題の下に、絵と見出しと説明の箱を 3 つ横に並べる
export const THREE_POINTS_EXAMPLE: ExampleDef = {
  id: kit.name("three-points"),
  title: kit.message("Three points"),
  whenToUse: kit.message("To put a few key points side by side on one slide"),
  aiDescription:
    "One slide with a title and three boxes side by side, each with a picture, a bold heading and a short explanation: for a few key points of the same weight.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    const point = (n: number, name: string, heading: string, body: string) => [
      card(`card${n}`, 60 + n * 400),
      picture(`picture${n}`, name, 60 + n * 400 + 180 - 32 * SCALE, 220),
      text(`point${n}`, 80 + n * 400, 370, 320, 210, `**${m(heading)}**\n\n${m(body)}`, 24, "center"),
    ]
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        text("title", 60, 60, 1160, 80, `**${m("Why we move to the new tool")}**`, 40),
        ...point(0, "clock", "Faster", "Reports take minutes, not a day"),
        ...point(1, "family", "Cheaper", "One plan for the whole team"),
        ...point(2, "lock", "Safer", "Every change is kept and can be undone"),
      ],
    }
  },
}

// 中に文字を書く形（角丸）: 枠 300 × 120 に、拡大率をかけて描く
const step = (id: string, x: number, caption: string) => ({
  id,
  item: "@matomezu/shape:shape-rounded",
  x,
  y: 240,
  w: 300,
  h: 120,
  scale: SCALE,
  props: { caption },
})
const arrow = (id: string, x: number) => ({
  id,
  item: "@matomezu/slide:slide-line",
  x,
  y: 290,
  w: 100,
  h: 20,
  props: { from: { x: 0, y: 0.5 }, to: { x: 1, y: 0.5 }, endHead: "arrow", width: 4 },
})

// 手順の流れ: 題の下に、手順の形 3 つを矢印でつなぎ、それぞれの下に説明を書く
export const STEPS_EXAMPLE: ExampleDef = {
  id: kit.name("steps"),
  title: kit.message("Steps"),
  whenToUse: kit.message("To show a few steps in order on one slide"),
  aiDescription:
    "One slide with a title and three rounded shapes joined left to right by arrows, each with a short explanation under it: for a few steps in order.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    const at = (n: number) => 60 + n * 430
    const phase = (n: number, caption: string, body: string) => [
      step(`step${n}`, at(n), m(caption)),
      text(`about${n}`, at(n), 390, 300, 160, m(body), 24, "center"),
    ]
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        text("title", 60, 60, 1160, 80, `**${m("How we roll it out")}**`, 40),
        ...phase(0, "Try", "One team uses it for a week"),
        arrow("arrow0", at(0) + 315),
        ...phase(1, "Share", "Show the results to everyone"),
        arrow("arrow1", at(1) + 315),
        ...phase(2, "Switch", "Move the whole team over"),
      ],
    }
  },
}
