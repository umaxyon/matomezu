// ページに付いたアノテーションのうち、効く物（base の utils/usable-annotations.ts）

import { expect, test } from "bun:test"
import type { Annotation } from "../../../web/src/core/annotation"
import { usableAnnotations } from "../../../web/src/plugins/base/utils/usable-annotations"
import { drawingPage, testBook } from "../../lineup"
import { CORE_CATALOG, pageOf } from "../../support"

const book = testBook("d", "D", [
  drawingPage("p", {
    title: "P",
    orientation: "portrait",
    items: [{ id: "a", item: "@matomezu/box:shape-nest-box", x: 0, y: 0, w: 64, h: 64, props: { caption: "A" } }],
  }),
])

const page = pageOf(book, "p")

// 送り先のワークルーム w の伝言
const note = (id: string, props: object): Annotation => ({
  id,
  annotation: "@matomezu/base:note",
  anchors: ["a"],
  props: { workroom: "w", removeOnRead: false, ...props },
})
const GOOD = note("c1", { text: "x", bubble: true, addedAt: "t" })
const BAD = note("c2", { ask: "later" })
const GONE: Annotation = { id: "c3", annotation: "@ex/notes:sticky", anchors: ["a"], props: {} }

test("効くアノテーションは、決まりを守る物だけ（W018・W019 の物と、結び付く物の id が空の壊れた物は除く）。除く物が無ければ同じ並び", () => {
  const broken = { ...GOOD, id: "c9", anchors: [] } as unknown as Annotation
  expect(usableAnnotations(CORE_CATALOG, page, [GOOD, BAD, GONE, broken])).toEqual([GOOD])
  const same = [GOOD]
  expect(usableAnnotations(CORE_CATALOG, page, same)).toBe(same)
})
