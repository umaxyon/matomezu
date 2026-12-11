// 図面の作例: 仕組みの構成（人・機械・データの絵を、置き場所ごとに入れ子の箱へ入れ、線でつなぐ）と、できる事と使う人（ユースケース図）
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
  y: 200,
  w,
  h: 300,
  props: {},
  blocks: [{ id: `${id}-name`, text: `**${name}**`, align: "left" }],
  shapes,
})
const line = (id: string, from: string, to: string, caption: string, both = false) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: both ? { startHead: "arrow", endHead: "arrow", caption } : { endHead: "arrow", caption },
})

// 仕組みの構成: 会社の中の社員とブラウザから、クラウドの中のサーバーとデータベースへ、何をやり取りするかを線の文字で書く
export const SYSTEM_EXAMPLE: ExampleDef = {
  id: kit.name("system"),
  title: kit.message("How a system is built"),
  whenToUse: kit.message("To show what a system is made of and what passes between its parts"),
  aiDescription:
    "The parts of a system as pictures (a person, a PC, a server, a database), put in nest boxes named for where they are (the company, the cloud), joined by arrowed lines across the boxes whose captions tell what passes between them.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "landscape",
    items: [
      nest("company", 80, 360, t(kit.message("Company")), [
        art("user", "person", 40, t(kit.message("Staff"))),
        art("pc", "pc", 220, t(kit.message("Browser"))),
      ]),
      nest("cloud", 600, 440, t(kit.message("Cloud")), [
        art("server", "server", 50, t(kit.message("Web server"))),
        art("db", "db", 300, t(kit.message("Database"))),
      ]),
      line("l1", "user", "pc", t(kit.message("Uses"))),
      line("l2", "pc", "server", t(kit.message("Asks"))),
      line("l3", "server", "db", t(kit.message("Reads and writes")), true),
    ],
  }),
}

// できる事 1 つ: 入れ子の箱の中に、字を中に書いた楕円（円の形を横長に）を縦に並べる
const doing = (id: string, row: number, caption: string) => ({
  id,
  item: "@matomezu/shape:shape-circle",
  x: 110,
  y: 70 + row * 90,
  w: 240,
  h: 50,
  props: { caption },
})
// 使う人と、できる事を結ぶ矢印の無い線
const uses = (id: string, from: string, to: string) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: { route: "straight" },
})

// できる事と使う人: 入れ子の箱（仕組み）の中に、できる事を楕円で並べ、箱の外の人の絵から、その人がする事へ矢印の無い線を引く
export const USECASE_EXAMPLE: ExampleDef = {
  id: kit.name("usecase"),
  title: kit.message("What can be done and by whom"),
  whenToUse: kit.message("To show what a system lets people do, and who does each"),
  aiDescription:
    "A use case diagram: a nest box named for the system holds what can be done as ellipses (circle shapes, wide) with the caption inside; the people outside the box are person pictures, joined by straight lines without arrows to what each does.",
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
        y: 330,
        props: { caption: t(kit.message("Customer")) },
      },
      { id: "clerk", item: "@matomezu/art:shape-person", x: 920, y: 330, props: { caption: t(kit.message("Clerk")) } },
      uses("u1", "customer", "find"),
      uses("u2", "customer", "order"),
      uses("u3", "customer", "pay"),
      uses("u4", "clerk", "check"),
      uses("u5", "clerk", "ship"),
    ],
  }),
}
