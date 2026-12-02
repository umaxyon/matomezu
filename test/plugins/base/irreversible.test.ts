import { expect, test } from "bun:test"
import { holdsIrreversible } from "../../../web/src/plugins/base/library/irreversible"
import { QUESTION } from "../../../web/src/plugins/page-types/question/question"
import { SLIDE } from "../../lineup"
import { newStore } from "../../support"

const Q = QUESTION.id

test("消す物が戻せないタイプを持つか: 中のバインダも見て、ほかのタイプだけなら持たない", () => {
  const catalog = newStore({ books: [] }).catalog.core
  const library = {
    pages: { p1: { kind: "page", id: "p1", type: Q }, p2: { kind: "page", id: "p2", type: SLIDE } },
    folders: {
      b1: { folderRole: "book", id: "b1", lineup: [{ kind: "binder", id: "q1" }] },
      b2: { folderRole: "book", id: "b2", lineup: [{ kind: "page", id: "p2" }] },
      q1: { folderRole: "binder", id: "q1", pageType: Q, lineup: [{ kind: "page", id: "p1" }] },
    },
  } as never
  expect(holdsIrreversible(catalog, library, "b1")).toBe(true)
  expect(holdsIrreversible(catalog, library, "q1")).toBe(true)
  expect(holdsIrreversible(catalog, library, "p1")).toBe(false)
  expect(holdsIrreversible(catalog, library, "b2")).toBe(false)
  expect(holdsIrreversible(catalog, library, "none")).toBe(false)
})
