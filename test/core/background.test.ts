// 背景（ページの slide。背景を持つタイプ）: 本体か背景かの判定、直している並びとステージの背景編集モード
import { expect, test } from "bun:test"
import { slideIsBackground } from "../../web/src/core/def/page-type"
import {
  editingBackground,
  endBackground,
  NO_PLACING,
  NOTHING_OPENED,
  newStage,
  openBook,
  openPage,
  openPrintPreview,
  shownPageId,
  startBackground,
} from "../../web/src/core/stage"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage, withSlide } from "../lineup"
import { BUILTIN_PARTS, CORE_CATALOG } from "../support"

const typeOf = (id: string) => BUILTIN_PARTS.pageTypes.find(t => t.id === id)!
const ELLIPSE = "@matomezu/slide:slide-ellipse"
const backdrop = { id: "bg", item: ELLIPSE, x: 10, y: 10, w: 100, h: 60, props: {} }
const pages = ["p1", "p2"].map(id => withSlide(drawingPage(id, { title: id.slice(1) }), [backdrop]))
const slides = ["p1", "p2"].map(id => withSlide(testPage(SLIDE, id, { title: id.slice(1) }), [backdrop]))
// タイプ type のページ p1・p2 のブック（スライドのページはバインダ 1 つに入れる）
const book = (type: typeof DRAWING | typeof SLIDE) =>
  testBook("b1", "B", type === SLIDE ? [testBinder("b1-slides", "B", SLIDE, ...slides)] : pages)

test("slide が背景か本体かは、タイプが slide に background を書いたかで決まる", () => {
  expect(slideIsBackground(typeOf(DRAWING))).toBe(true)
  expect(slideIsBackground(typeOf("@matomezu/flowchart:flowchart"))).toBe(true)
  expect(slideIsBackground(typeOf(SLIDE))).toBe(false)
  expect(slideIsBackground(typeOf("@matomezu/markdown:markdown"))).toBe(false) // slide を持たない
})

test("背景編集モードには、背景を持つタイプのページを開いている間だけ入れる。入ると選択と置こうとしている物を捨てる", () => {
  const open = (type: typeof DRAWING | typeof SLIDE) => openBook(CORE_CATALOG, newStage("s1"), book(type))
  expect(editingBackground(startBackground(CORE_CATALOG, open(DRAWING)))).toBe(true)
  expect(editingBackground(startBackground(CORE_CATALOG, open(SLIDE)))).toBe(false) // 本体のタイプには無い
  expect(startBackground(CORE_CATALOG, newStage("s1")).edits).toBe("items") // 何も開いていない
  const busy = { ...open(DRAWING), selection: ["x"], placing: ELLIPSE as never }
  const entered = startBackground(CORE_CATALOG, busy)
  expect(entered.selection).toEqual([])
  expect(entered.placing).toBe(NO_PLACING)
  const left = endBackground({ ...entered, selection: ["bg"] })
  expect(left.edits).toBe("items")
  expect(left.selection).toEqual([])
})

test("背景編集モードの間は、ページを替えない。印刷プレビューを開いて閉じても残り、別のブックを開くと抜ける", () => {
  const b = book(DRAWING)
  const entered = startBackground(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s1"), b))
  expect(openPage(CORE_CATALOG, entered, b, "p2")).toBe(entered)
  expect(openPrintPreview(entered).edits).toBe("slide")
  expect(openBook(CORE_CATALOG, entered, b).edits).toBe("items")
  expect(shownPageId(openPage(CORE_CATALOG, endBackground(entered), b, "p2").opened ?? NOTHING_OPENED)).toBe("p2")
})
