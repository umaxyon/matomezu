// タスクボード: はじめに見せるストーリーの地図から、プロジェクトボード（全部のチケットをレーンに並べる）に入る
import { expect, type Locator } from "@playwright/test"
import { afterFrames } from "./frames"
import { stillBox } from "./motion"

export const showProjectBoard = (board: Locator) => board.getByRole("button", { name: "プロジェクトボード" }).click()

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
