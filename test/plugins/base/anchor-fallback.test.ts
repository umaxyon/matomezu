// アンカーの表の、id の物の要素を引く順: 付けるときに押した要素、代わりでない要素、代わりのアンカー（rank が FALLBACK。書庫のツリーの行）の要素。描かれていない物は飛ばす。
// 同じ鍵で描いた要素がいくつ在っても、外した物だけを外す（2 つの作業机が同じワーカーブックを映すときなど）
import { expect, test } from "bun:test"
import { type Anchors, FALLBACK, newAnchors } from "../../../web/src/plugins/base/stand/anchor-table"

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

// 決まる前の覚えを、付けた（told）か付けずに閉じたとして終える
const settle = (anchors: Anchors, told: boolean) => {
  const trial = anchors.trial()
  if (trial) anchors.settle(trial, told)
}

// ツリーの行（代わり）と右の行（代わりでない）を、同じ物に付けた表
function twoRows() {
  const anchors = newAnchors()
  const tree = el()
  const row = el()
  const leaveTree = anchors.ref("b1", BOOK, { rank: FALLBACK })(tree)
  const leaveRow = anchors.ref("b1", BOOK)(row)
  return { anchors, tree, row, leaveTree, leaveRow }
}

test("付けるときに押した要素が先になる。その要素が外れれば代わりでない要素に戻り、また描いても覚えは戻らない", () => {
  const { anchors, tree, row, leaveTree } = twoRows()
  anchors.choose([{ id: "b1", el: tree }])
  expect(anchors.element("b1")).toBe(tree)
  expect(anchors.onFallback("b1")).toBe(true)
  settle(anchors, true)
  leaveTree?.()
  expect(anchors.element("b1")).toBe(row)
  expect(anchors.onFallback("b1")).toBe(false)
  anchors.ref("b1", BOOK, { rank: FALLBACK })(tree)
  expect(anchors.element("b1")).toBe(row)
})

test("付けずに閉じれば押す前に戻り、付けたあとは戻らない", () => {
  const { anchors, tree, row } = twoRows()
  anchors.choose([{ id: "b1", el: tree }])
  settle(anchors, true)
  anchors.choose([{ id: "b1", el: row }])
  expect(anchors.element("b1")).toBe(row)
  settle(anchors, false)
  expect(anchors.element("b1")).toBe(tree)
  settle(anchors, false)
  expect(anchors.element("b1")).toBe(tree)
})

test("付けずに続けて押せば、戻る先は初めに押す前の要素", () => {
  const { anchors, tree, row } = twoRows()
  anchors.choose([{ id: "b1", el: tree }])
  anchors.choose([{ id: "b1", el: tree }])
  settle(anchors, false)
  expect(anchors.element("b1")).toBe(row)
})

test("同じ順位の要素が 2 つでも、押した方になる。同じ物を 2 つ囲めば、代わりでない要素になる", () => {
  const anchors = newAnchors()
  const [a, b] = [el(), el()]
  const ref = anchors.ref("b1", BOOK, { rank: FALLBACK })
  ref(a)
  ref(b)
  anchors.choose([{ id: "b1", el: b }])
  expect(anchors.element("b1")).toBe(b)
  const row = el()
  anchors.ref("b1", BOOK)(row)
  anchors.choose([
    { id: "b1", el: b },
    { id: "b1", el: row },
  ])
  expect(anchors.element("b1")).toBe(row)
})

test("描かれていない要素は飛ばし、次の要素になる", () => {
  const hidden = new Set<Element>()
  const anchors = newAnchors(e => !hidden.has(e))
  const [tree, row] = [el(), el()]
  anchors.ref("b1", BOOK, { rank: FALLBACK })(tree)
  anchors.ref("b1", BOOK)(row)
  hidden.add(row)
  expect(anchors.element("b1")).toBe(tree)
  hidden.delete(row)
  expect(anchors.element("b1")).toBe(row)
})

test("前に押したときの終わりは、あとから押した物の覚えに効かない", () => {
  const { anchors, tree, row } = twoRows()
  anchors.choose([{ id: "other", el: el() }])
  const first = anchors.trial()!
  anchors.choose([{ id: "b1", el: tree }])
  anchors.settle(first, true)
  anchors.settle(first, false)
  expect(anchors.element("b1")).toBe(tree)
  settle(anchors, false)
  expect(anchors.element("b1")).toBe(row)
})
