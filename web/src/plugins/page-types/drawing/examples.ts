// 図面の作例: 仕組みの構成（人・機械・データの絵を線でつなぐ）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

const art = (id: string, picture: string, x: number, caption: string) => ({
  id,
  item: `@matomezu/art:shape-${picture}`,
  x,
  y: 300,
  props: { caption },
})
const line = (id: string, from: string, to: string, caption: string) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: { caption },
})

// 仕組みの構成: 使う人から、ブラウザ・サーバー・データベースへ、何をやり取りするかを線の文字で書く
export const SYSTEM_EXAMPLE: ExampleDef = {
  id: kit.name("system"),
  title: kit.message("How a system is built"),
  whenToUse: kit.message("To show what a system is made of and what passes between its parts"),
  aiDescription:
    "The parts of a system as pictures (a person, a PC, a server, a database) in a row, joined by lines whose captions tell what passes between them.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "landscape",
    items: [
      art("user", "person", 90, t(kit.message("User"))),
      art("pc", "pc", 350, t(kit.message("Browser"))),
      art("server", "server", 610, t(kit.message("Server"))),
      art("db", "db", 870, t(kit.message("Database"))),
      line("l1", "user", "pc", t(kit.message("Uses"))),
      line("l2", "pc", "server", t(kit.message("Asks"))),
      line("l3", "server", "db", t(kit.message("Reads and writes"))),
    ],
  }),
}
