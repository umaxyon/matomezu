// 形が描くのに使うほかのページの読み口（usedPagesOf）: 定義の drawsFrom が答えた id だけを下の読み口から引く

import { expect, test } from "bun:test"
import { NO_PAGE } from "../../web/src/core/book"
import type { Page } from "../../web/src/core/schema/page"
import { usedPagesOf } from "../../web/src/core/used-pages"
import { DRAWING } from "../lineup"
import { newStore } from "../support"

const page = (id: string): Page => ({ id, type: DRAWING, title: id, version: 1 }) as unknown as Page
const scrapTo = (target: string) => ({
  id: "s",
  item: "@matomezu/scrap:shape-scrap-box",
  x: 0,
  y: 0,
  props: { page: target, area: { x: 0, y: 0, w: 100, h: 100 }, scale: 1 },
})

test("drawsFrom の答えたページだけを引き、ほかの id は NO_PAGE", () => {
  const catalog = newStore().catalog.core
  const shelf = new Map([
    ["a", page("a")],
    ["b", page("b")],
  ])
  const used = usedPagesOf(catalog, scrapTo("a") as never, id => shelf.get(id) ?? NO_PAGE)
  expect(used.page("a")).toEqual(page("a"))
  expect(used.page("b")).toBe(NO_PAGE)
  // drawsFrom を持たない形は何も読めない
  const box = { id: "x", item: "@matomezu/box:shape-box", x: 0, y: 0, props: {} }
  expect(usedPagesOf(catalog, box as never, id => shelf.get(id) ?? NO_PAGE).page("a")).toBe(NO_PAGE)
})
