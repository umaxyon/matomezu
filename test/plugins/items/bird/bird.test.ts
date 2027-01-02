// 鳥のシェイプ（@matomezu/bird）: 鳥の種類・配色・向きを選んで置ける。止まった鳥の絵（still.json）は、印の付いた種類のどれも形が合う

import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { BIRD_KIND_VALUES } from "../../../../web/src/plugins/base/birds"
import { parseStills } from "../../../../web/src/plugins/base/birds/still"
import { BIRD_SHAPE } from "../../../../web/src/plugins/items/bird/bird"
import { sizedStore } from "../../../support"

test("鳥の種類・配色・向きを選んで置け、無い鳥と無い向きは断る", () => {
  const store = sizedStore()
  const place = (props: Record<string, unknown>) =>
    store.actions.perform(
      "@matomezu/paper:item-place",
      { item: BIRD_SHAPE.id, at: { x: 100, y: 100 }, props, crowd: "push" },
      { page: "p1" },
    ).ok
  const inko = { bird: "@matomezu/base:bird-kind-inko", facing: "left", caption: "インコ" }
  expect(place(inko)).toBe(true)
  const page = pagesOf(store.state.getState().books.b1 as Book)[0]!
  expect(shapesOf(page).find(s => s.id === "n1")?.props).toEqual(inko)
  expect(place({ bird: "@matomezu/base:bird-kind-none" })).toBe(false)
  expect(place({ ...inko, facing: "back" })).toBe(false)
})

test("止まった鳥の絵がある種類は、正面・左・右の絵が形に合う", () => {
  const files = `${import.meta.dir}/../../../../web/src/plugins/base/files`
  for (const { data } of BIRD_KIND_VALUES) {
    expect(data.still).toBe(true)
    const stills = parseStills(JSON.parse(readFileSync(`${files}/${data.dir}/still.json`, "utf8")))
    expect(Object.values(stills).every(s => s.faces.length > 0)).toBe(true)
  }
})
