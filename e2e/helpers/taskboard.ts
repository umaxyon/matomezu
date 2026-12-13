// タスクボード: はじめに見せるプロジェクトボード（全部のチケットをレーンに並べる）から、題の帯のバッジでストーリーの地図に移る
import { expect, type Locator, type Page } from "@playwright/test"
import { aiPerform } from "./ai"
import { afterFrames } from "./frames"
import { stillBox } from "./motion"

// 参加が確定した AI として、プロジェクトを 1 つ足す（足せたことを確かめる。名前を省けば P）。足した物の答えの result を返す
export async function addProject(page: Page, args: object = {}) {
  const added = await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: { name: "P", ...args } })
  expect(added.ok, JSON.stringify(added)).toBe(true)
  return added.result
}

export const showStoryMap = (board: Locator) =>
  board.locator("[data-board-switch]").getByRole("button", { name: "ストーリーマップ" }).click()

// タスクボード board（[data-board] の枠）が入り終わるまで待つ。idle になるのは入る動きの始まりで、そこから枠が広がり、
// 中のボードが遅れて右から滑り込む（reduced-motion でも動く）。中の動きは stillBox が見ないので、ここで待つ。止まった枠の箱を返す
export async function boardEntered(board: Locator) {
  await expect(board).toHaveAttribute("data-state", "idle")
  await expect
    .poll(async () => {
      await afterFrames(board.page())
      return board.evaluate(e => e.getAnimations({ subtree: true }).length)
    })
    .toBe(0)
  return stillBox(board)
}
