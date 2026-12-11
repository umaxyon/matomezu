// アンカーの表: 代わりのアンカー（rank が FALLBACK。書庫のツリーの行）は、同じ id のほかのアンカーが無いときだけ、その物の要素になる。
// 同じ鍵で描いた要素がいくつ在っても、外した物だけを外す（2 つの作業机が同じワーカーブックを映すときなど）
import { expect, test } from "bun:test"
import { FALLBACK, newAnchors } from "../../../web/src/plugins/base/stand/anchor-table"

const el = () => document.createElement("button")
const BOOK = { book: "b1" }

test("ふつうのアンカーが在れば、その物の要素はそちら。外すと代わりのアンカーに替わり、両方外すまで名指すブックは残る", () => {
  const anchors = newAnchors()
  const tree = el()
  const row = el()
  const leaveTree = anchors.ref("b1", BOOK, { rank: FALLBACK })(tree)
  expect(anchors.element("b1")).toBe(tree)
  const leaveRow = anchors.ref("b1", BOOK)(row)
  expect(anchors.element("b1")).toBe(row)
  leaveRow?.()
  expect(anchors.element("b1")).toBe(tree)
  expect(anchors.books()).toEqual(["b1"])
  expect(anchors.book("b1")).toBe("b1")
  leaveTree?.()
  expect(anchors.element("b1")).toBeUndefined()
  expect(anchors.books()).toEqual([])
})

test("同じ鍵で付けた 2 つの要素の片方を外しても、もう片方は残る", () => {
  const anchors = newAnchors()
  const a = el()
  const b = el()
  const ref = anchors.ref("b1", BOOK, { rank: FALLBACK })
  const leaveA = ref(a)
  ref(b)
  leaveA?.()
  expect(anchors.element("b1")).toBe(b)
  expect(b.hasAttribute("data-anchor")).toBe(true)
  expect(a.hasAttribute("data-anchor")).toBe(false)
  expect(anchors.books()).toEqual(["b1"])
})
