import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import { rectsOf } from "../../../web/src/plugins/base"
import { blocksOf } from "../../boxes"
import { drawingPage, testBook } from "../../lineup"
import { newStore, savedRows } from "../../support"

// 外したプラグインの星（大きさ無し）と、外したプラグインの線（星から箱へ）が残る図面
const book = testBook("u1", "星の残る図", [
  drawingPage("u1-p1", {
    title: "P",
    items: [
      { id: "s", item: "@foo/stars:star", x: 40, y: 40, props: { points: 5 } },
      { id: "b", item: "@matomezu/box:shape-nest-box", x: 400, y: 40, props: {}, blocks: blocksOf("b", "箱") },
      { id: "l", item: "@foo/stars:beam", from: "s", to: "b", props: {} },
    ],
  }),
])

const page = (store: ReturnType<typeof newStore>) => pagesOf(store.state.getState().books.u1!)[0]!

test("機能台帳に無いアイテムのあるブックも読め、知らない形は 64×64 の四角として並べ、動かし・消せる。知らない物のデータはそのまま残る", () => {
  const store = newStore({ saved: savedRows([book]) })
  expect(store.state.getState().partial.map(n => n.code)).toEqual(["W007"])
  expect(rectsOf(store.catalog.core, page(store)).get("s")).toEqual({ x: 40, y: 40, w: 64, h: 64 })
  expect(
    store.actions.perform("@matomezu/paper:item-move", { items: ["s"], by: { x: 20, y: 0 } }, { page: "u1-p1" }).ok,
  ).toBe(true)
  expect(page(store).items?.find(i => i.id === "s") as unknown).toEqual({
    id: "s",
    item: "@foo/stars:star",
    x: 60,
    y: 40,
    props: { points: 5 },
  })
  // ほかのアクションでも、知らない線はそのまま残る
  expect(
    store.actions.perform("@matomezu/paper:item-update", { item: "b", props: { color: "#336699" } }, { page: "u1-p1" })
      .ok,
  ).toBe(true)
  expect(page(store).items?.find(i => i.id === "l") as unknown).toEqual(pagesOf(book)[0]!.items?.[2])
  expect(store.actions.perform("@matomezu/paper:item-remove", { items: ["s"] }, { page: "u1-p1" }).ok).toBe(true)
  expect(page(store).items?.map(i => i.id)).not.toContain("s")
})
