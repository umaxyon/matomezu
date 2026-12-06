// HTMLの作例: 比較表
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

// 比較表
export const COMPARISON_EXAMPLE: ExampleDef = {
  id: kit.name("comparison"),
  title: kit.message("Comparison table"),
  whenToUse: kit.message("To compare a few choices side by side on the same points"),
  aiDescription: "A table that compares choices (the columns) on the same points (the rows), with a short heading.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    const row = (cells: readonly string[], tag = "td") => `<tr>${cells.map(c => `<${tag}>${c}</${tag}>`).join("")}</tr>`
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      html: [
        `<h1>${m("Compare the plans")}</h1>`,
        "<table>",
        row([m("Plan"), m("Light"), m("Standard")], "th"),
        row([m("Price a month"), "1,000", "3,000"]),
        row([m("Users"), "5", "50"]),
        row([m("Support by phone"), "-", "✓"]),
        "</table>",
      ].join("\n"),
    }
  },
}
