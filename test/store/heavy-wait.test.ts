// 時間のかかる計算（貼り付け・複製）は、処理中の表示（busy）を画面が描いてから行う。待つ間の次の操作は、先に計算を行ってから行う

import { expect, test } from "bun:test"
import { pagesOf } from "../../web/src/core/book"
import { type ItemPage, shapesOf } from "../../web/src/core/placed"
import { createHeavyWait } from "../../web/src/store/heavy-wait"
import { NEST_BOX } from "../boxes"
import { sizedStore, worldRows } from "../support"

// 画面が描くのを、テストが paint で進める窓。箱を 1 つ置いて選んでおく
function ready() {
  const paints: (() => void)[] = []
  const store = sizedStore({ afterPaint: run => void paints.push(run) })
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: NEST_BOX, at: { x: 0, y: 0 } },
    { page: "p1" },
  )
  if (!placed.ok) throw new Error(placed.reason)
  const before = shapesOf(pageIn(store)).length
  store.actions.select("s1", [(placed.result as { item: string }).item])
  return {
    store,
    added: () => shapesOf(pageIn(store)).length - before,
    busy: () => store.state.getState().busy,
    paint: () => {
      for (const run of paints.splice(0)) run()
    },
  }
}
const pageIn = (store: ReturnType<typeof sizedStore>) =>
  pagesOf(store.state.getState().books.b1!)[0] as unknown as ItemPage

test("複製は、処理中にしてから画面が描くのを待って行い、終わると処理中でなくなる", () => {
  const w = ready()
  expect(w.store.actions.command("s1", "@matomezu/paper:paper-duplicate")).toBe(true)
  expect([w.busy(), w.added()]).toEqual([true, 0])
  w.paint()
  expect([w.busy(), w.added()]).toEqual([false, 1])
})

test("描く前に次の操作が来たら、待っている計算を先に行う。描いたあとに 2 度は行わない", () => {
  const w = ready()
  w.store.actions.command("s1", "@matomezu/paper:paper-duplicate")
  w.store.actions.command("s1", "@matomezu/paper:paper-duplicate")
  expect([w.busy(), w.added()]).toEqual([true, 1])
  w.paint()
  expect([w.busy(), w.added()]).toEqual([false, 2])
})

test("待つ間にページが消えたら行わず、処理中のままにしない", () => {
  const w = ready()
  w.store.actions.command("s1", "@matomezu/paper:paper-duplicate")
  w.store.receive({ ...worldRows([]), settings: {} }, [])
  expect(w.busy()).toBe(true)
  w.paint()
  expect(w.busy()).toBe(false)
})

test("計算が投げても、処理中のままにしない", () => {
  let paint = () => {}
  const wait = createHeavyWait({
    changed: () => {},
    options: {
      afterPaint: run => {
        paint = run
      },
    },
  })
  wait.hold(() => {
    throw new Error("stopped")
  })
  expect(wait.busy()).toBe(true)
  expect(() => paint()).toThrow("stopped")
  expect(wait.busy()).toBe(false)
})
