// マークダウンの作例: 議事録
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

// 議事録
export const MINUTES_EXAMPLE: ExampleDef = {
  id: kit.name("minutes"),
  title: kit.message("Meeting notes"),
  whenToUse: kit.message("To write down a meeting: what was decided and what is left to do"),
  aiDescription: "Notes of a meeting in Markdown: a heading, then what was decided and the tasks left, as lists.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      text: [
        `# ${m("Weekly meeting")}`,
        "",
        `## ${m("Decided")}`,
        `- ${m("Release on the 20th")}`,
        `- ${m("Keep the old screen for a month")}`,
        "",
        `## ${m("To do")}`,
        `- [ ] ${m("Update the manual")}`,
        `- [ ] ${m("Tell the customers")}`,
        "",
      ].join("\n"),
    }
  },
}
