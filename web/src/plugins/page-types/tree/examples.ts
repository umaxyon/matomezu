// ツリーの作例: 目標を分解する
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

// 目標を分解する
export const GOAL_EXAMPLE: ExampleDef = {
  id: kit.name("goal"),
  title: kit.message("Break down a goal"),
  whenToUse: kit.message("To break a goal or a theme down into its parts, level by level"),
  aiDescription:
    "A goal broken down level by level: the root is the goal, its children the areas, and their children the concrete tasks.",
  content: t => {
    const m = (key: string) => t(kit.message(key as never))
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      root: {
        id: "root",
        caption: m("Launch the new service"),
        children: [
          {
            id: "dev",
            caption: m("Development"),
            children: [
              { id: "api", caption: m("Build the API") },
              { id: "ui", caption: m("Build the screens") },
            ],
          },
          {
            id: "sales",
            caption: m("Sales"),
            children: [
              { id: "price", caption: m("Make the price list") },
              { id: "visit", caption: m("Visit customers") },
            ],
          },
          { id: "support", caption: m("Support"), children: [{ id: "manual", caption: m("Write the manual") }] },
        ],
      },
    }
  },
}
