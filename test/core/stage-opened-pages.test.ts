// ステージが覚える開いたページの並び: バインダ・参照エントリのタブへ戻ると最後に開いたページ、ブックを開き直す・ほかを開く・閉じると忘れる
import { expect, test } from "bun:test"
import { placeAt, type StagePlace } from "../../web/src/core/address"
import type { ReferenceEntry } from "../../web/src/core/schema/book"
import { NO_REFERENCE, newStage, openedReference, type Stage, shownPageId } from "../../web/src/core/stage"
import { closeBook, openBinder, openBook, openPage, openReference } from "../../web/src/core/stage-open"
import { screenOf } from "../../web/src/core/window"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG, libraryWith, newStore } from "../support"

const ref = (id: string, of: string): ReferenceEntry => ({ kind: "reference", id, of: { kind: "binder", id: of } })
const slides = testBinder("x1", "説明", SLIDE, testPage(SLIDE, "s1"), testPage(SLIDE, "s2"), testPage(SLIDE, "s3"))
const A = testBook("A", "A", [drawingPage("a1"), slides])
const B = testBook("B", "B", [drawingPage("b1"), ref("r1", "x1")])
const library = libraryWith([A, B])

// ブック A を開き、バインダのスライド s3 を開いてから、バインダの外のページ a1 へ移ったステージ
const leftAt3 = (): Stage =>
  openPage(CORE_CATALOG, openPage(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s"), A), A, "s3"), A, "a1")

test("バインダのタブを押すと、最初は最初のページ。ほかのページへ移って戻ると、最後に開いていたページ", () => {
  const first = openBinder(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s"), A), A, "x1")
  expect(shownPageId(first.opened)).toBe("s1")
  const back = openBinder(CORE_CATALOG, leftAt3(), A, "x1")
  expect(shownPageId(back.opened)).toBe("s3")
})

test("並びは新しい順で重ねず、ページを開いたときだけ足す", () => {
  const s = openPage(CORE_CATALOG, openBinder(CORE_CATALOG, leftAt3(), A, "x1"), A, "s2")
  expect(s.openedPages).toEqual(["s2", "s3", "a1"])
})

test("同じブックを開き直す・ほかのブックを開いて戻る・閉じると忘れ、バインダは最初のページから", () => {
  const again = openBinder(CORE_CATALOG, openBook(CORE_CATALOG, leftAt3(), A), A, "x1")
  expect(shownPageId(again.opened)).toBe("s1")
  const away = openBook(CORE_CATALOG, openBook(CORE_CATALOG, leftAt3(), B), A)
  expect(shownPageId(openBinder(CORE_CATALOG, away, A, "x1").opened)).toBe("s1")
  expect(closeBook(leftAt3()).openedPages).toEqual([])
})

test("最後に開いていたページがバインダから無くなっていれば、最初のページ", () => {
  const without3 = testBook("A", "A", [
    drawingPage("a1"),
    testBinder("x1", "説明", SLIDE, testPage(SLIDE, "s1"), testPage(SLIDE, "s2")),
  ])
  expect(shownPageId(openBinder(CORE_CATALOG, leftAt3(), without3, "x1").opened)).toBe("s1")
})

test("バインダを指す参照エントリのタブも、離れて戻ると最後に選んでいたページ。名指したページはそれが勝つ", () => {
  const chosen = (s: Stage) => {
    const o = openedReference(s.opened)
    return o === NO_REFERENCE ? undefined : o.chosen
  }
  const opened = openBook(CORE_CATALOG, newStage("s"), B)
  const at2 = openReference(library, opened, B, "r1", "s2")
  const left = openPage(CORE_CATALOG, at2, B, "b1")
  expect(chosen(openReference(library, left, B, "r1"))).toBe("s2")
  expect(chosen(openReference(library, left, B, "r1", "s3"))).toBe("s3")
})

test("ブラウザの戻る・進むで同じブックの場所を当てはめても、開いたページの並びは残る", () => {
  const store = newStore({ books: [A] })
  const { catalog, state, actions } = store
  const stage = () => screenOf(state.getState().window).stages[0]!
  actions.openPage(stage().id, "s3")
  actions.openPage(stage().id, "a1")
  const place: StagePlace = {
    outermost: "A",
    page: "a1",
    binder: null,
    reference: null,
    zoom: 1,
    pan: { x: 0, y: 0 },
    states: {},
  }
  const win = placeAt(catalog.core, state.getState(), state.getState().window, {
    screens: [
      {
        id: "c2",
        def: "@matomezu/base:book-screen",
        props: {},
        states: {},
        stages: { places: [place], current: 0, share: 0.5 },
      },
    ],
    order: ["c2"],
    arrangement: "@matomezu/base:one-screen",
    arrangementValue: {},
    window: {},
  })
  expect(screenOf(win).stages[0]!.openedPages).toContain("s3")
})
