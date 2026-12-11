// スライドの作例: 要点を 3 つ並べる 1 枚・手順を流れで見せる 1 枚・表紙・前と後を比べる 1 枚
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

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
// スライドに置く物 1 つ（枠と props をそのまま書く）
const put = (id: string, item: string, x: number, y: number, w: number, h: number, props: object) => ({
  id,
  item: `@matomezu/slide:${item}`,
  x,
  y,
  w,
  h,
  props,
})
// 小さな見出しと大きな題（要点・手順・前と後の 1 枚の頭）
const heading = (kicker: string, title: string) => [
  put("kicker", "slide-text", 60, 40, 700, 29, { text: kicker, fontSize: 22, color: "muted" }),
  put("title", "slide-text", 60, 76, 1160, 63, { text: `**${title}**`, fontSize: 48 }),
]

// 要点 1 つ: 塗った長方形（枠なし）の上に、絵と見出しを横に並べ、その下に代表色の大きな一言と、薄い色の小さな説明を書く
const point = (n: number, picture: string, title: string, figure: string, body: string) => {
  const x = 60 + n * 400
  return [
    put(`card${n}`, "slide-rectangle", x, 190, 360, 380, { fill: "#f2f5fb", stroke: "none" }),
    {
      id: `picture${n}`,
      item: `@matomezu/art:shape-${picture}`,
      x: x + 30,
      y: 215,
      w: 96,
      scale: 1.5,
      props: { caption: "" },
    },
    put(`title${n}`, "slide-text", x + 140, 233, 200, 47, { text: `**${title}**`, fontSize: 36 }),
    put(`figure${n}`, "slide-text", x + 30, 345, 310, 63, { text: `**${figure}**`, fontSize: 48, color: "primary" }),
    put(`body${n}`, "slide-text", x + 30, 430, 300, 58, { text: body, fontSize: 22, color: "muted" }),
  ]
}

// 要点を 3 つ: 小さな見出しと大きな題の下に、要点の長方形を 3 つ横に並べ、下の端に、いつからかを小さく書く
export const THREE_POINTS_EXAMPLE: ExampleDef = {
  id: kit.name("three-points"),
  title: kit.message("Three points"),
  whenToUse: kit.message("To put a few key points side by side on one slide"),
  aiDescription:
    "One slide with a small muted kicker over a large bold title, and three filled rectangles (no outline) side by side: each with a picture and a bold heading in a row, the point in a word or two in large type of the primary color, and a short explanation in small muted type; a small muted line at the bottom right tells when. For a few key points of the same weight.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        ...heading(m("Changing our tools"), m("Three reasons to move to the new tool")),
        ...point(0, "clock", m("Faster"), m("1 day → 10 minutes"), m("Time it takes to make a report")),
        ...point(1, "family", m("Cheaper"), m("1 plan"), m("One plan for the whole team")),
        ...point(2, "lock", m("Safer"), m("All kept"), m("Every change is kept and can be undone")),
        put("when", "slide-text", 60, 615, 1160, 26, {
          text: m("Everyone uses it from January"),
          fontSize: 20,
          align: "right",
          color: "muted",
        }),
      ],
    }
  },
}

// 手順 1 つ: 番号の丸の下に、角丸の文字の箱で手順の名前（最後の手順は代表色で塗る）、その下に薄い色の説明と、かかる日数の札
const step = (n: number, name: string, body: string, days: string, last: boolean) => {
  const x = 60 + n * 430
  return [
    {
      id: `number${n}`,
      item: "@matomezu/shape:shape-number-circle",
      x: x + 120,
      y: 210,
      w: 60,
      h: 60,
      scale: 1.618,
      props: { caption: `${n + 1}`, captionAlign: "center" },
    },
    put(`name${n}`, "slide-text", x, 290, 300, 87, {
      text: `**${name}**`,
      fontSize: 36,
      align: "center",
      ...(last
        ? { color: "#ffffff", box: { form: "rounded", fill: "primary", stroke: "none" } }
        : { box: { form: "rounded", fill: "#ffffff", stroke: "muted", width: 2 } }),
    }),
    put(`about${n}`, "slide-text", x, 420, 300, 40, { text: body, fontSize: 22, align: "center", color: "muted" }),
    put(`days${n}`, "slide-text", x + 90, 480, 120, 46, {
      text: `**${days}**`,
      fontSize: 20,
      align: "center",
      color: "primary",
      box: { form: "rounded", fill: "#eef6ff", stroke: "none" },
    }),
  ]
}
// 手順のあいだの、字の無い太い矢印
const arrow = (n: number) =>
  put(`arrow${n}`, "slide-block-arrow", 375 + n * 430, 303, 100, 60, { text: "", fill: "muted", stroke: "none" })

// 手順の流れ: 小さな見出しと大きな題の下に、手順 3 つを太い矢印でつなぎ、下の端の帯に、まとめの一文を大きく書く
export const STEPS_EXAMPLE: ExampleDef = {
  id: kit.name("steps"),
  title: kit.message("Steps"),
  whenToUse: kit.message("To show a few steps in order on one slide"),
  aiDescription:
    "One slide with a small muted kicker over a large bold title, and three steps left to right joined by block arrows without text: each a number circle over a rounded text box with the step's name in bold (the last step filled with the primary color), a short muted explanation under it and a small label of how long it takes; a pale band across the bottom holds the sum-up in bold.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        ...heading(m("Changing our tools"), m("How we roll it out")),
        ...step(0, m("Try"), m("One team uses it for a week"), m("1 week"), false),
        arrow(0),
        ...step(1, m("Share"), m("Show the results to everyone"), m("1 day"), false),
        arrow(1),
        ...step(2, m("Switch"), m("Move the whole team over"), m("2 weeks"), true),
        put("band", "slide-rectangle", 0, 580, 1280, 140, { fill: "#f2f2f4", stroke: "none" }),
        put("sum", "slide-text", 60, 625, 1160, 42, {
          text: `**${m("In 3 weeks, the whole team is on the new tool")}**`,
          fontSize: 32,
          align: "center",
        }),
      ],
    }
  },
}

// 表紙: 紙いっぱいに青海波の模様を右下へ寄せて敷き、白い長方形の上に、大きな題と、薄い色の小さな会と日付を真ん中に書く
export const COVER_EXAMPLE: ExampleDef = {
  id: kit.name("cover"),
  title: kit.message("Cover"),
  whenToUse: kit.message("To open a set of slides with its title"),
  aiDescription:
    "A cover slide: a pale pattern over the whole paper (seigaiha, thicker toward the bottom right), a white rectangle in the middle, and on it the title, large and bold, with the meeting and date under it, small and muted.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        {
          id: "pattern",
          item: "@matomezu/slide:slide-pattern",
          x: 0,
          y: 0,
          w: 1280,
          h: 720,
          props: { pattern: "@matomezu/slide:pattern-seigaiha", color: "#dbe7f5", corner: "bottom-right" },
        },
        {
          id: "plate",
          item: "@matomezu/slide:slide-rectangle",
          x: 140,
          y: 200,
          w: 1000,
          h: 320,
          props: { fill: "#ffffff", stroke: "none" },
        },
        text("title", 180, 250, 920, 110, `**${m("Change how we take inquiries")}**`, 56, "center"),
        {
          id: "meeting",
          item: "@matomezu/slide:slide-text",
          x: 180,
          y: 380,
          w: 920,
          h: 100,
          props: {
            text: `${m("Support team meeting")}\n${m("December 18, 2026")}`,
            fontSize: 28,
            align: "center",
            color: "muted",
          },
        },
      ],
    }
  },
}

// 前か後の 1 枚: 塗った長方形に、色の札・大きな数・その意味・箇条書きを縦に並べる。後の 1 枚は代表色で目立たせ、前の 1 枚は薄い色で控える
const side = (
  id: string,
  x: number,
  look: { fill: string; stroke: object; color: string },
  label: string,
  figure: string,
  meaning: string,
  points: readonly string[],
) => [
  put(`${id}-card`, "slide-rectangle", x, 190, 470, 380, { fill: look.fill, ...look.stroke }),
  put(`${id}-label`, "slide-text", x + 30, 215, 140, 51, {
    text: `**${label}**`,
    fontSize: 22,
    align: "center",
    color: "#ffffff",
    box: { form: "rounded", fill: look.color, stroke: "none" },
  }),
  put(`${id}-figure`, "slide-text", x + 30, 270, 260, 104, { text: `**${figure}**`, fontSize: 72, color: look.color }),
  put(`${id}-meaning`, "slide-text", x + 30, 390, 410, 26, { text: meaning, fontSize: 20, color: "muted" }),
  put(`${id}-points`, "slide-text", x + 30, 460, 410, 68, {
    text: points.map(p => `- ${p}`).join("\n"),
    fontSize: 26,
  }),
]

// 前と後を比べる: 小さな見出しと大きな題の下に、今（薄い色）とこれから（代表色）の 2 枚を矢印でつなぎ、比べる数を大きく書いて、
// 変わった所を吹き出しで指す。下の端に、いつからかを小さく書く
export const BEFORE_AFTER_EXAMPLE: ExampleDef = {
  id: kit.name("before-after"),
  title: kit.message("Before and after"),
  whenToUse: kit.message("To show what changes, side by side with how it is now"),
  aiDescription:
    "One slide comparing now and after a change: a small muted kicker over a large bold title; two filled rectangles side by side joined by a block arrow, each with a small colored label, the figure to compare in large type (muted for now, the primary color for after), what it means in small muted type, and bullets; a callout points at the new figure, and a small muted line at the bottom right tells when.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    const hours = m("Hours until the answer")
    return {
      paper: "@matomezu/base:ratio-16x9",
      orientation: "landscape",
      slide: [
        put("kicker", "slide-text", 60, 40, 700, 29, {
          text: m("Reviewing the inquiry desk"),
          fontSize: 22,
          color: "muted",
        }),
        put("title", "slide-text", 60, 76, 1160, 63, {
          text: `**${m("Halve the time until the answer")}**`,
          fontSize: 48,
        }),
        ...side(
          "now",
          60,
          { fill: "#f2f2f4", stroke: { stroke: "none" }, color: "muted" },
          m("Now"),
          m("5 hours"),
          hours,
          [m("Take them by mail"), m("Choose who handles each by hand")],
        ),
        put("change", "slide-block-arrow", 560, 385, 160, 80, {
          text: m("Change"),
          color: "#ffffff",
          fill: "primary",
          stroke: "none",
        }),
        ...side(
          "after",
          750,
          { fill: "#eef6ff", stroke: { stroke: "primary", width: 3 }, color: "primary" },
          m("From now on"),
          m("2 hours"),
          hours,
          [m("Take them by a form"), m("Choose who handles each automatically")],
        ),
        put("point", "slide-callout", 1048, 290, 160, 60, {
          text: `**${m("Less than half")}**`,
          fontSize: 22,
          align: "center",
          fill: "#fff7d6",
          stroke: "warn",
          tail: { x: -0.25, y: 0.6 },
        }),
        put("when", "slide-text", 60, 615, 1160, 26, {
          text: m("One team tries it in December, and everyone uses it from January"),
          fontSize: 20,
          align: "right",
          color: "muted",
        }),
      ],
    }
  },
}
