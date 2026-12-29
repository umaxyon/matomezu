// 箱のバーのコマンドが断られたら、トーストで知らせる
import { expect, test } from "bun:test"
import { BOX_SET_BLOCK, BOX_SET_VALIGN } from "../../../../web/src/plugins/items/box/commands"
import { NEST_BOX } from "../../../boxes"
import { sizedStore } from "../../../support"

// 紙に置いた内包ボックスと、出ているトーストの種類
function withBox() {
  const { state, actions } = sizedStore()
  const placed = actions.perform(
    "@matomezu/paper:item-place",
    { item: NEST_BOX, at: { x: 100, y: 100 } },
    { page: "p1" },
  )
  if (!placed.ok) throw new Error("the box was not placed")
  return {
    box: (placed.result as { item: string }).item,
    actions,
    toasts: () => state.getState().toasts.map(t => t.kind),
  }
}

test("ブロックの寄せと幅が断られたら、知らせる", () => {
  const { box, actions, toasts } = withBox()
  actions.command("s1", BOX_SET_BLOCK.id, { box, block: "gone", props: { align: "center" } })
  expect(toasts()).toEqual(["warn"])
})

test("縦の位置が断られたら、知らせる", () => {
  const { actions, toasts } = withBox()
  actions.command("s1", BOX_SET_VALIGN.id, { box: "gone", vAlign: "top" })
  expect(toasts()).toEqual(["warn"])
})
