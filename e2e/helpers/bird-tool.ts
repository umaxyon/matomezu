import { expect, type Page } from "@playwright/test"
import { picker, pickTool } from "./tool-picker"

// 物の無い所 at で右ボタンを長押しし、右プレスメニューから鳥ツールにする
export async function pickBird(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
}

type Point = { x: number; y: number }

// 囲むときのマウス移動。範囲のテストは中点で一度区切り、スクリーンのテストは一度に動かす。
export async function drag(page: Page, from: Point, to: Point, path: "direct" | "midpoint" = "direct") {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  if (path === "midpoint") await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: path === "midpoint" ? 4 : 8 })
  await page.mouse.up()
}
