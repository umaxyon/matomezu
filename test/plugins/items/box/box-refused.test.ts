// 箱のバーのコマンドが断られたら、トーストで知らせる
import { expect, test } from "bun:test"
import { BOX_SET_BLOCK, BOX_SET_VALIGN } from "../../../../web/src/plugins/items/box/commands"
import { NEST_BOX } from "../../../boxes"
import { sizedStore } from "../../../support"

test("縦の位置・ブロックの寄せと幅が断られたら、知らせる", () => {
  const { state, actions } = sizedStore()
  const placed = actions.perform(
    "@matomezu/paper:item-place",
    { item: NEST_BOX, at: { x: 100, y: 100 } },
    { page: "p1" },
  )
  expect(placed.ok).toBe(true)
  const box = placed.ok ? (placed.result as { item: string }).item : ""
  const toasts = () => state.getState().toasts.length
  actions.command("s1", BOX_SET_BLOCK.id, { box, block: "gone", props: { align: "center" } })
  expect(toasts()).toBe(1)
  actions.command("s1", BOX_SET_VALIGN.id, { box: "gone", vAlign: "top" })
  expect(toasts()).toBeGreaterThan(0)
  expect(state.getState().toasts.every(t => t.kind === "warn")).toBe(true)
})
