// 線だけが紙の外へ出たページを、可変ページにする・広い紙に変えたあとの、元に戻す・やり直す（ノーマライズステップ pages/variable-pages.ts）。
// 戻すときは形だけが紙に収まるかを見る。ほかの人が足した形が、戻した紙の外に出るなら断る
import { expect, test } from "bun:test"
import type { Rect } from "../../../web/src/core/geom"
import { extentOf } from "../../../web/src/plugins/base"
import { settingsAt } from "../../../web/src/plugins/base/book-settings/read"
import { DRAWING, FLOWCHART, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, newStore, pageOf, settled, worldRows } from "../../support"

const PAPER = { w: 1123, h: 794 } // A4 横
const BOTTOM = [100, 300, 500].map(x => ({ x, y: PAPER.h - 48 }))
const RIGHT = [100, 250, 400].map(y => ({ x: PAPER.w - 120, y }))
const LEFT = [100, 250, 400].map(y => ({ x: 0, y }))
const GROW = { grows: true }
const A3 = { paper: "@matomezu/base:a3" }
const ON = { page: "p1" }

// 形 3 つを at に置き、線でつないで、線を紙の外へ出したページ
async function linesOffPaper(type: typeof DRAWING | typeof FLOWCHART, at: readonly { x: number; y: number }[]) {
  const items = at.map((p, i) => ({
    id: `s${i}`,
    item: "@matomezu/shape:shape-rounded",
    ...p,
    w: 120,
    h: 48,
    props: {},
  }))
  const store = newStore({
    books: [testBook("b1", "本", [testPage(type, "p1", { items } as never)] as never)] as never,
  })
  const page = () => pageOf(store.state.getState().books.b1 as never, "p1")
  for (const [from, to] of [
    ["s0", "s2"],
    ["s2", "s0"],
    ["s0", "s1"],
    ["s1", "s0"],
    ["s1", "s2"],
  ] as const)
    expect(store.actions.perform("@matomezu/line:line-connect", { from, to }, ON).ok).toBe(true)
  await settled()
  const drawn = extentOf(CORE_CATALOG, page(), settingsAt(CORE_CATALOG, page())) as Rect
  expect(drawn.x < 0 || drawn.x + drawn.w > PAPER.w || drawn.y + drawn.h > PAPER.h).toBe(true)
  return { store, page }
}

test.each([
  ["図面を下の端から可変に", DRAWING, BOTTOM, GROW],
  ["図面を右の端から可変に", DRAWING, RIGHT, GROW],
  ["図面を下の端から A3 に", DRAWING, BOTTOM, A3],
  ["図面を右の端から A3 に", DRAWING, RIGHT, A3],
  ["フローチャートを下の端から可変に", FLOWCHART, BOTTOM, GROW],
  ["フローチャートを左の端から可変に", FLOWCHART, LEFT, GROW],
  ["フローチャートを右の端から A3 に", FLOWCHART, RIGHT, A3],
] as const)("線が紙の外へ出たページも、変えたあとで元に戻せて、やり直せる: %s", async (_, type, at, change) => {
  const { store, page } = await linesOffPaper(type, at)
  const before = page()
  expect(store.actions.perform("@matomezu/base:page-update", change, ON).ok).toBe(true)
  await settled()
  const after = page()
  expect(after).not.toEqual(before)
  store.actions.command("s1", "@matomezu/base:undo")
  await settled()
  expect(page()).toEqual(before)
  store.actions.command("s1", "@matomezu/base:redo")
  await settled()
  expect(page()).toEqual(after)
})

test("ほかの人が足した形が、戻した紙の外に出るなら、元に戻すのを断る", async () => {
  const { store, page } = await linesOffPaper(DRAWING, BOTTOM)
  expect(store.actions.perform("@matomezu/base:page-update", GROW, ON).ok).toBe(true)
  await settled()
  const added = {
    id: "other",
    item: "@matomezu/shape:shape-rounded",
    x: PAPER.w + 200,
    y: 100,
    w: 120,
    h: 48,
    props: {},
  }
  const wide = page()
  const book = store.state.getState().books.b1
  store.receive(
    { ...worldRows([{ ...book, lineup: [{ ...wide, items: [...(wide.items ?? []), added] }] }]), settings: {} },
    [],
  )
  await settled()
  const grown = page()
  expect(grown.items?.some(i => i.id === "other")).toBe(true)
  store.actions.command("s1", "@matomezu/base:undo")
  await settled()
  expect(page()).toEqual(grown)
})
