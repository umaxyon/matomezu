// ツリーの作例: 目標を分解する（節が文なので左から伸ばす）と、会社の組織（節が単語なので上から伸ばす）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

type Text = (key: string) => string
const textOf =
  (t: (key: never) => string): Text =>
  key =>
    t(kit.message(key as never) as never)

// 目標を分解する: 根が目標、子が分野ごとの目標、孫が具体的な作業。どれも文なので、左から右へ伸ばし、20 字で折り返す
export const GOAL_EXAMPLE: ExampleDef = {
  id: kit.name("goal"),
  title: kit.message("Break down a goal"),
  whenToUse: kit.message("To break a goal or a theme down into its parts, level by level"),
  aiDescription:
    "A goal broken down level by level: the root is the goal, its children the areas' aims, and their children the concrete tasks. The nodes are sentences, so the tree grows to the right (grow right) and wraps them (node-size wrap-20): sentences side by side from the top would run wide.",
  content: t => {
    const m = textOf(t)
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      settings: {
        "@matomezu/tree:grow": "right",
        "@matomezu/tree:node-size": "wrap-20",
        "@matomezu/tree:line-shape": "elbow",
      },
      root: {
        id: "root",
        caption: `**${m("Start the new service in April")}**`,
        children: [
          {
            id: "dev",
            caption: m("Development: finish building by the end of March"),
            children: [
              { id: "api", caption: m("Build the server's API by February") },
              { id: "ui", caption: m("Build the screens and have them tried in the company") },
            ],
          },
          {
            id: "sales",
            caption: m("Sales: win the first 10 customers"),
            children: [
              { id: "price", caption: m("Make the price list and get it approved") },
              { id: "visit", caption: m("Visit our customers and hear them out") },
            ],
          },
          {
            id: "support",
            caption: m("Support: let people solve their problems themselves"),
            children: [{ id: "manual", caption: m("Write the user's manual") }],
          },
        ],
      },
    }
  },
}

// 会社の組織: 根が社長、子が部、孫がチームや拠点、その下が人。どれも単語なので、上から下へ伸ばし、部ごとに色を分ける
export const ORGANIZATION_EXAMPLE: ExampleDef = {
  id: kit.name("organization"),
  title: kit.message("Organization chart"),
  whenToUse: kit.message("To show who belongs where in an organization"),
  aiDescription:
    "An organization: the root is the head, its children the departments, then the teams and the people. The nodes are single words, so the tree grows down from the top (the default) and each department has its own color, which its nodes take.",
  content: t => {
    const m = textOf(t)
    return {
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      settings: {
        "@matomezu/tree:node-size": "grow",
        "@matomezu/tree:node-shape": "box",
        "@matomezu/tree:line-shape": "elbow",
      },
      root: {
        id: "root",
        caption: `**${m("President")}**`,
        color: "primary",
        children: [
          {
            id: "dev",
            caption: m("Development department"),
            color: "secondary",
            children: [
              {
                id: "screens",
                caption: m("Screen team"),
                color: "secondary",
                children: [
                  { id: "sato", caption: m("Sato"), color: "secondary" },
                  { id: "suzuki", caption: m("Suzuki"), color: "secondary" },
                ],
              },
              {
                id: "servers",
                caption: m("Server team"),
                color: "secondary",
                children: [{ id: "takahashi", caption: m("Takahashi"), color: "secondary" }],
              },
            ],
          },
          {
            id: "admin",
            caption: m("Administration department"),
            color: "muted",
            children: [
              { id: "general", caption: m("General affairs"), color: "muted" },
              { id: "accounting", caption: m("Accounting"), color: "muted" },
            ],
          },
          {
            id: "sales",
            caption: m("Sales department"),
            color: "success",
            children: [
              {
                id: "east",
                caption: m("East Japan"),
                color: "success",
                children: [{ id: "tanaka", caption: m("Tanaka"), color: "success" }],
              },
              {
                id: "west",
                caption: m("West Japan"),
                color: "success",
                children: [
                  { id: "ito", caption: m("Ito"), color: "success" },
                  { id: "watanabe", caption: m("Watanabe"), color: "success" },
                ],
              },
            ],
          },
        ],
      },
    }
  },
}
