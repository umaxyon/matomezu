// 紙に置く・貼る・付け替える・大きさを変えるアクションの断りの文: 当たったわけ 1 つを、どの引数・形・線かで名指す

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import type { ItemPage } from "../../../web/src/core/placed"
import type { Book } from "../../../web/src/core/schema/book"
import { itemNotAllowedText } from "../../../web/src/plugins/base"
import { type PasteArgs, pasted } from "../../../web/src/plugins/paper/placing/clip"
import { placedOrDeclined } from "../../../web/src/plugins/paper/placing/place-target"
import { NEST_BOX } from "../../boxes"
import { CORE_CATALOG, newStore } from "../../support"

const BOX = "@matomezu/art:shape-pc"
const LINE = "@matomezu/line:connector-line"
const NOT_ON_DRAWING = "@matomezu/shape:shape-star"
const NOT_A_DRAWING_THEME = "@matomezu/markdown:github-like"

type Store = ReturnType<typeof newStore>
const page = (store: Store) => pagesOf(store.state.getState().books.b1 as Book)[0] as unknown as ItemPage
const run = (store: Store, action: string, args: object) =>
  store.actions.perform(action as never, args as never, { page: "p1" } as never)
const detail = (done: ReturnType<typeof run>) => (done.ok ? "" : (done as { detail?: string }).detail)
const place = (store: Store, item: string, args: object = {}) => {
  const done = run(store, "@matomezu/paper:item-place", { item, w: 120, h: 80, ...args })
  if (!done.ok) throw new Error(`could not place ${item}: ${done.reason}`)
  return (done.result as { item: string }).item
}
const placeRefusal = (store: Store, args: object) => detail(run(store, "@matomezu/paper:item-place", args))
const pasteRefusal = (store: Store, args: Partial<PasteArgs>) => {
  let n = 0
  const done = pasted(CORE_CATALOG, page(store), () => `new${n++}`, { shapes: [], crowd: "push", ...args })
  return "declined" in done ? done.declined : ""
}
const boxData = (id: string, extra: object = {}) => ({ id, item: BOX, x: 0, y: 0, w: 120, h: 80, props: {}, ...extra })

test("item-place: 形でないアイテムは、形でないと断る", () => {
  expect(placeRefusal(newStore(), { item: LINE })).toBe(`${LINE} is not a shape`)
})

test("item-place: 一番小さい幅・高さより小さい w・h は、その大きさを添えて断る", () => {
  const store = newStore()
  expect(placeRefusal(store, { item: BOX, w: 10 })).toBe(`w 10 is under the smallest width of ${BOX}, 64`)
  expect(placeRefusal(store, { item: BOX, h: 10 })).toBe(`h 10 is under the smallest height of ${BOX}, 24`)
})

test("item-place: 無い親は無いと、子を持てない親は持てないと断る", () => {
  const store = newStore()
  const box = place(store, BOX, { at: { x: 0, y: 0 } })
  expect(placeRefusal(store, { item: BOX, parent: "zz" })).toBe("there is no shape zz on the page")
  expect(placeRefusal(store, { item: BOX, parent: box, at: { x: 0, y: 0 } })).toBe(`${box} takes no children`)
})

test("item-reparent: 無い親・自分の中・子を持てない親を、それぞれ名指して断る", () => {
  const store = newStore()
  const nest = place(store, NEST_BOX, { at: { x: 0, y: 0 }, w: 300, h: 300 })
  const inner = place(store, BOX, { parent: nest, at: { x: 0, y: 0 } })
  const box = place(store, BOX, { at: { x: 500, y: 0 } })
  const reparent = (item: string, parent: string) =>
    detail(run(store, "@matomezu/paper:item-reparent", { item, parent }))
  expect(reparent(box, "zz")).toBe("there is no shape zz on the page")
  expect(reparent(nest, inner)).toBe(`${inner} is ${nest} itself or inside it`)
  expect(reparent(nest, nest)).toBe(`${nest} is ${nest} itself or inside it`)
  expect(reparent(inner, box)).toBe(`${box} takes no children`)
})

test("item-resize: 一番小さい幅より小さい w は、その幅を添えて断る", () => {
  const store = newStore()
  const box = place(store, BOX, { at: { x: 0, y: 0 } })
  expect(detail(run(store, "@matomezu/paper:item-resize", { item: box, w: 10 }))).toBe(
    `w 10 is under the smallest width of ${BOX}, 64`,
  )
})

test("貼る: 写しの形が使えないわけを、その形を名指して断る", () => {
  const store = newStore()
  expect(pasteRefusal(store, {})).toBe("there are no shapes to paste")
  expect(pasteRefusal(store, { shapes: [{ id: "a" }] })).toBe(
    "shape a has no item: give the item's data as read_book gives it",
  )
  expect(pasteRefusal(store, { shapes: [{ ...boxData("a"), item: NOT_ON_DRAWING }] })).toBe(
    `shape a: ${itemNotAllowedText("@matomezu/drawing:drawing", NOT_ON_DRAWING)}`,
  )
  expect(pasteRefusal(store, { shapes: [boxData("a", { w: 10 })] })).toBe(
    `shape a: w 10 is under the smallest width of ${BOX}, 64`,
  )
  expect(pasteRefusal(store, { shapes: [{ item: BOX, x: 0, y: 0, props: {}, size: 3 }] })).toMatch(/^shapes\[0\]: /)
  expect(
    pasteRefusal(store, {
      shapes: [{ id: "a", item: NEST_BOX, x: 0, y: 0, w: 200, h: 200, props: { theme: NOT_A_DRAWING_THEME } }],
    }),
  ).toBe("the theme of shape a is not one page type @matomezu/drawing:drawing can use")
})

test("貼る: 子の形が使えなければ、その子を名指して断る", () => {
  const store = newStore()
  const nest = { id: "a", item: NEST_BOX, x: 0, y: 0, w: 300, h: 300, props: {} }
  expect(pasteRefusal(store, { shapes: [{ ...nest, shapes: [boxData("b", { w: 10 })] }] })).toBe(
    `shape b: w 10 is under the smallest width of ${BOX}, 64`,
  )
  expect(pasteRefusal(store, { shapes: [{ ...nest, shapes: [{ ...boxData("b"), item: NOT_ON_DRAWING }] }] })).toBe(
    `shape b: ${itemNotAllowedText("@matomezu/drawing:drawing", NOT_ON_DRAWING)}`,
  )
})

test("貼る: 写しの線が使えないわけを、その線を名指して断る", () => {
  const store = newStore()
  const shapes = [boxData("a"), boxData("b", { x: 300 })]
  const line = { id: "l", item: LINE, from: "a", to: "b", props: {} }
  expect(pasteRefusal(store, { shapes, connectors: [{ id: "l" }] })).toBe(
    "line l has no item: give the line's data as read_book gives it",
  )
  expect(pasteRefusal(store, { shapes, connectors: [{ ...line, item: BOX }] })).toBe(
    `line l: ${BOX} is not a connector`,
  )
  expect(pasteRefusal(store, { shapes, connectors: [{ ...line, from: 3 }] })).toMatch(
    new RegExp(`^line l: from does not fit ${LINE}: `),
  )
  expect(pasteRefusal(store, { shapes, connectors: [{ ...line, to: "zz" }] })).toBe(
    "line l joins zz, which is not among the pasted shapes",
  )
})

test("貼る: 無い親・子を持てない親・紙に収まらない所を、それぞれ名指して断る", () => {
  const store = newStore()
  const box = place(store, BOX, { at: { x: 0, y: 0 } })
  const shapes = [boxData("a")]
  expect(pasteRefusal(store, { shapes, parent: "zz" })).toBe("there is no shape zz on the page")
  expect(pasteRefusal(store, { shapes, parent: box })).toBe(`${box} takes no children`)
  expect(pasteRefusal(store, { shapes, at: { x: -500, y: -500 } })).toBe("they do not fit on the paper there")
})

test("親の中で紙に収まらない所は、親を添えて断る（item-place・item-reparent・貼る）", () => {
  const store = newStore()
  const nest = place(store, NEST_BOX, { at: { x: 0, y: 0 }, w: 300, h: 300 })
  const box = place(store, BOX, { at: { x: 500, y: 0 } })
  const far = { x: 5000, y: 5000 }
  expect(placeRefusal(store, { item: BOX, parent: nest, at: far })).toBe(
    `it does not fit on the paper there, inside ${nest}`,
  )
  expect(detail(run(store, "@matomezu/paper:item-reparent", { item: box, parent: nest, at: far }))).toBe(
    `it does not fit on the paper there, inside ${nest}`,
  )
  expect(pasteRefusal(store, { shapes: [boxData("a")], parent: nest, at: far })).toBe(
    `they do not fit on the paper there, inside ${nest}`,
  )
})

test("形のデータとして確かめる: 表に無いアイテムは、無いと断る", () => {
  expect(placedOrDeclined(CORE_CATALOG, { item: "@x/none:shape", id: "a", x: 0, y: 0 })).toEqual({
    declined: "there is no item type @x/none:shape",
  })
})

test("item-move: 無い形と、ほかと違う所にある形を、それぞれ名指して断る", () => {
  const store = newStore()
  const nest = place(store, NEST_BOX, { at: { x: 0, y: 0 }, w: 300, h: 300 })
  const inner = place(store, BOX, { parent: nest, at: { x: 0, y: 0 } })
  const box = place(store, BOX, { at: { x: 500, y: 0 } })
  const move = (items: string[], by = { x: 0, y: 0 }) =>
    detail(run(store, "@matomezu/paper:item-move", { items, by, crowd: "push" }))
  expect(move([box, "zz"])).toBe("there is no shape zz on the page")
  expect(move([box, inner])).toBe(
    `${inner} is not in the same place as ${box}: move together only shapes of the page, or children of the same shape`,
  )
  expect(move([box], { x: -5000, y: 0 })).toBe("they do not fit on the paper there")
})

test("置けないアイテムの断りは、そのアイテムとページのタイプを名指し、置けるアイテムを actions のページのタイプの全文で読むよう指す", () => {
  expect(itemNotAllowedText("@matomezu/drawing:drawing", "@matomezu/box:shape-box")).toBe(
    'page type @matomezu/drawing:drawing does not allow item @matomezu/box:shape-box (the items it allows are items of the page type: actions ids ["@matomezu/drawing:drawing"])',
  )
  expect(itemNotAllowedText("@matomezu/slide-page:slide", "@matomezu/box:shape-box", "slide")).toBe(
    'page type @matomezu/slide-page:slide does not allow @matomezu/box:shape-box on its slide (the items it allows there are slide.items of the page type: actions ids ["@matomezu/slide-page:slide"])',
  )
})
