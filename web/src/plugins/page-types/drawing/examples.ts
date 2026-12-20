// 図面の作例: 仕組みの構成（人・機械・データの絵を、置き場所ごとに入れ子の箱へ入れ、線でつなぐ）、できる事と使う人（ユースケース図）、案を比べて選ぶ、数字を見て相談する（後の 2 つはデータセットの作例を描く）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

// 絵 1 つ（x・y は入れ子の箱の中の位置）
const art = (id: string, picture: string, x: number, caption: string) => ({
  id,
  item: `@matomezu/art:shape-${picture}`,
  x,
  y: 100,
  props: { caption },
})
// 入れ子の箱 1 つ: 左上に太字の名前を書き、中に絵を入れる
const nest = (id: string, x: number, w: number, name: string, shapes: readonly object[]) => ({
  id,
  item: "@matomezu/box:shape-nest-box",
  x,
  y: 120,
  w,
  h: 260,
  props: {},
  blocks: [{ id: `${id}-name`, text: `**${name}**`, align: "left" }],
  shapes,
})
const line = (
  id: string,
  from: string,
  to: string,
  caption: string,
  look: "one-way" | "both" | "dashed" = "one-way",
) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: {
    ...(look === "both" ? { startHead: "arrow" } : {}),
    ...(look === "dashed" ? { dash: "dashed" } : {}),
    endHead: "arrow",
    caption,
  },
})
// 注意書き 1 つ: 色（info・warn）と見出しと、箇条書きの本文
const notice = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  caption: string,
  body: string,
) => ({
  id,
  item: "@matomezu/box:shape-notice",
  x,
  y,
  w,
  h,
  props: { textColor: color, caption, body },
})

// 仕組みの構成: 会社の中の社員とブラウザから、クラウドの中のサーバーとデータベースへ、何をやり取りするかを線の文字で書く。
// 仕組みの外のサービス（メールの配信）は箱の外に置いて点線でつなぎ、気を付ける所を注意書きに書く
export const SYSTEM_EXAMPLE: ExampleDef = {
  id: kit.name("system"),
  usageTour: "@matomezu/base:page-tour",
  title: kit.message("How a system is built"),
  whenToUse: kit.message("To show what a system is made of and what passes between its parts"),
  aiDescription:
    "The parts of a system as pictures (a person, a PC, a server, a database), put in nest boxes named for where they are (the company, the cloud), joined by arrowed lines across the boxes whose captions tell what passes between them; an outside service (mail delivery) stands outside the boxes, joined by a dashed line, and a notice below tells what to take care of.",
  content: t => {
    const m = (key: Parameters<typeof kit.message>[0]) => t(kit.message(key))
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      items: [
        nest("company", 60, 340, m("Company"), [
          art("user", "person", 40, m("Staff")),
          art("pc", "pc", 200, m("Browser")),
        ]),
        nest("cloud", 480, 400, m("Cloud"), [
          art("server", "server", 50, m("Web server")),
          art("db", "db", 260, m("Database")),
        ]),
        {
          id: "mail",
          item: "@matomezu/art:shape-mail",
          x: 930,
          y: 220,
          props: { caption: m("Mail delivery (an outside service)") },
        },
        line("l1", "user", "pc", m("Uses")),
        line("l2", "pc", "server", m("Asks")),
        line("l3", "server", "db", m("Reads and writes"), "both"),
        line("l4", "server", "mail", m("Asks it to send"), "dashed"),
        notice(
          "care",
          60,
          470,
          820,
          72,
          "info",
          m("What to take care of"),
          `- ${m("The database cannot be seen from outside the cloud")}\n- ${m("Mail goes through an outside service, so orders still come in when it stops")}`,
        ),
      ],
    }
  },
}

// できる事 1 つ: 入れ子の箱の中に、字を中に書いた楕円（円の形を横長に）を縦に並べる
const doing = (id: string, row: number, caption: string) => ({
  id,
  item: "@matomezu/shape:shape-circle",
  x: 110,
  y: 70 + row * 90,
  w: 240,
  h: 50,
  props: { caption, captionAlign: "center" },
})
// 使う人と、できる事を結ぶ矢印の無い線: 人の絵の、楕円の側の辺の真ん中から出て、楕円の人の側の端へ入る（線が交わらない）。personOn は人が楕円のどちら側に居るか。
// exitAt・enterAt は左上の角から右回りのふち一周の割合（人の絵は 36×52、楕円は 240×50）
const uses = (id: string, from: string, to: string, personOn: "left" | "right") => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props:
    personOn === "left"
      ? { route: "straight", exitAt: (36 + 26) / 176, enterAt: (240 + 50 + 240 + 25) / 580 }
      : { route: "straight", exitAt: (36 + 52 + 36 + 26) / 176, enterAt: (240 + 25) / 580 },
})

// できる事と使う人: 入れ子の箱（仕組み）の中に、できる事を楕円で並べ、箱の外の人の絵から、その人がする事へ矢印の無い線を引く
export const USECASE_EXAMPLE: ExampleDef = {
  id: kit.name("usecase"),
  usageTour: "@matomezu/base:page-tour",
  title: kit.message("What can be done and by whom"),
  whenToUse: kit.message("To show what a system lets people do, and who does each"),
  aiDescription:
    "A use case diagram: a nest box named for the system holds what can be done as ellipses (circle shapes, wide) with the caption inside; the people outside the box are person pictures, joined by straight lines without arrows to what each does. Each line is fixed with exitAt and enterAt to leave the middle of the picture's side facing the ellipses and to enter the near end of its ellipse, so the lines fan out from one point without crossing; each person stands level with the middle of the ellipses they use.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "landscape",
    items: [
      {
        id: "shop",
        item: "@matomezu/box:shape-nest-box",
        x: 330,
        y: 120,
        w: 460,
        h: 520,
        props: {},
        blocks: [{ id: "shop-name", text: `**${t(kit.message("Online shop"))}**`, align: "center" }],
        shapes: [
          doing("find", 0, t(kit.message("Find items"))),
          doing("order", 1, t(kit.message("Order"))),
          doing("pay", 2, t(kit.message("Pay"))),
          doing("check", 3, t(kit.message("Check orders"))),
          doing("ship", 4, t(kit.message("Ship"))),
        ],
      },
      {
        id: "customer",
        item: "@matomezu/art:shape-person",
        x: 140,
        y: 275,
        props: { caption: t(kit.message("Customer")) },
      },
      { id: "clerk", item: "@matomezu/art:shape-person", x: 920, y: 500, props: { caption: t(kit.message("Clerk")) } },
      uses("u1", "customer", "find", "left"),
      uses("u2", "customer", "order", "left"),
      uses("u3", "customer", "pay", "left"),
      uses("u4", "clerk", "check", "right"),
      uses("u5", "clerk", "ship", "right"),
    ],
  }),
}

// 案 1 つ: 案の名前を見出しにしたリストに、良い点と気になる点の 2 行（仕切り線付きの見出しと箇条書き）を書く。行を足す「＋」は出さず、高さは行に合わせる（どの案も本文が 2 行ずつ）
type Row = { caption: string; points: readonly string[] }
const option = (id: string, x: number, caption: string, good: Row, worry: Row) => ({
  id,
  item: "@matomezu/list:shape-list",
  x,
  y: 40,
  w: 334,
  h: 207,
  props: {
    caption,
    captionAlign: "left",
    checklist: false,
    zebra: false,
    rowStyle: "card",
    addButton: false,
    checkedGray: false,
    checkedOrder: "none",
  },
  children: [row(`${id}-good`, good), row(`${id}-worry`, worry)],
})
const row = (id: string, { caption, points }: Row) => ({
  id,
  item: "list.row",
  props: { caption, rule: true, body: points.map(p => `- ${p}`).join("\n"), captionAlign: "left", bodyAlign: "left" },
})

// 案を比べて選ぶ: 案ごとの良い点と気になる点をリストで並べ、レーダーチャート（データセットの作例「案の評価」）で比べ、勧める案と決めてほしい事を注意書きに書く
export const COMPARE_OPTIONS_EXAMPLE: ExampleDef = {
  id: kit.name("compare-options"),
  title: kit.message("Compare options and choose"),
  whenToUse: kit.message("To lay out a few options side by side and ask which to take"),
  aiDescription:
    "Lists side by side, one per option, each with a row of good points and a row of worries (a bold caption with a rule, and bullets); the recommended option's caption ends with a colored mark. A radar chart draws the options' scores from a dataset (the dataset example @matomezu/data:option-scores). Notices below tell why one option is recommended (info) and what is to be decided (warn).",
  content: t => {
    const m = (key: Parameters<typeof kit.message>[0]) => t(kit.message(key))
    const good = m("Good points")
    const worry = m("Worries")
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      items: [
        option(
          "option-a",
          40,
          m("Option A: build it ourselves"),
          { caption: good, points: [m("Built just as we want")] },
          { caption: worry, points: [m("Takes half a year"), m("Not enough people to build it")] },
        ),
        option(
          "option-b",
          394,
          `${m("Option B: use a product")} {success:${m("Recommended")}}`,
          { caption: good, points: [m("Ready next month"), m("Only a monthly fee")] },
          { caption: worry, points: [m("Cannot change the details")] },
        ),
        option(
          "option-c",
          748,
          m("Option C: hire a company"),
          { caption: good, points: [m("Changes can be asked for"), m("No hands needed inside")] },
          { caption: worry, points: [m("Work to find the company"), m("Ongoing upkeep costs")] },
        ),
        {
          id: "scores",
          item: "@matomezu/data:shape-data",
          x: 748,
          y: 277,
          w: 334,
          h: 300,
          props: {
            dataset: "@matomezu/data:option-scores",
            caption: m("Compared on five points"),
            captionAlign: "center",
            rule: false,
            body: "",
            bodyAlign: "left",
            textAt: "top",
            bar: "vertical",
            sort: "none",
            crowd: "skip",
            skip: "even",
            view: "radar",
            x: "point",
            series: [{ column: "option-a" }, { column: "option-b" }, { column: "option-c" }],
          },
        },
        notice(
          "why",
          40,
          277,
          688,
          72,
          "info",
          m("Why option B"),
          `- ${m("Ready next month, and the lowest cost")}\n- ${m("Less freedom, but the standard features do what we need now")}`,
        ),
        notice(
          "decide",
          40,
          377,
          688,
          54,
          "warn",
          m("To be decided"),
          m("Whether to go with option B. Option C if freedom comes first"),
        ),
      ],
    }
  },
}

// 数字を見て相談する: 見出しの下に、最後の月の数を前の月と比べる数字のカード（外枠を描かない）（データセットの作例「問い合わせの月ごとの数」）と、
// 状態に色のバッジを付けた表（データセットの作例「未対応の問い合わせ」）を並べ、相談したい事を注意書きに書く
export const TALK_WITH_NUMBERS_EXAMPLE: ExampleDef = {
  id: kit.name("talk-with-numbers"),
  title: kit.message("Talk it over with numbers"),
  whenToUse: kit.message("To show where the numbers stand and ask what to do"),
  aiDescription:
    "A heading on top names the month; number cards under it (with no border) show the last month against the month before, each with its unit and whether going up is good (the dataset example @matomezu/data:inquiries-by-month); a table below shows the open items with a colored badge for each state (the dataset example @matomezu/data:open-inquiries); a notice (warn) beside it asks what to do, with the choices as bullets.",
  content: t => {
    const m = (key: Parameters<typeof kit.message>[0]) => t(kit.message(key))
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      items: [
        {
          id: "title",
          item: "@matomezu/box:shape-heading",
          x: 40,
          y: 30,
          props: { text: m("Inquiries in November"), fontSize: 28 },
        },
        {
          id: "cards",
          item: "@matomezu/data:shape-data",
          x: 40,
          y: 84,
          w: 1040,
          h: 96,
          props: {
            dataset: "@matomezu/data:inquiries-by-month",
            caption: "",
            captionAlign: "left",
            rule: false,
            body: "",
            bodyAlign: "left",
            textAt: "top",
            border: "none",
            bar: "vertical",
            sort: "none",
            crowd: "skip",
            skip: "even",
            view: "card",
            x: "month",
            series: [
              { column: "received", unit: m("unit: inquiries"), delta: "up-good" },
              { column: "hours", unit: m("unit: hours"), delta: "down-good" },
              { column: "open", unit: m("unit: inquiries"), delta: "down-good" },
            ],
          },
        },
        {
          id: "open",
          item: "@matomezu/data:shape-data",
          x: 40,
          y: 210,
          w: 600,
          h: 260,
          props: {
            dataset: "@matomezu/data:open-inquiries",
            caption: m("Open inquiries"),
            captionAlign: "left",
            rule: false,
            body: "",
            bodyAlign: "left",
            textAt: "top",
            bar: "vertical",
            sort: "none",
            crowd: "skip",
            skip: "even",
            view: "table",
            series: [],
            cellVisuals: {
              state: {
                visual: "badge",
                colors: { [m("In progress")]: "info", [m("Looking into it")]: "warn", [m("Late")]: "error" },
              },
            },
          },
        },
        notice(
          "ask",
          680,
          210,
          400,
          108,
          "warn",
          m("What to talk over"),
          `${m("More inquiries came in, and 9 are still open.")}\n${m("What do we do with the 2 late ones?")}\n- ${m("Move Sato's to Tanaka")}\n- ${m("Ask them to wait just this week")}`,
        ),
      ],
    }
  },
}
