// その場の編集の入力Form（useInPlaceInput）: 物ごとに入力Formを持つ形（見出し・星の段階評価）を同じ紙に 2 つ置いても、書いている字が消えず、
// 直接ほかの物へ移っても字が混ざらず、確定・取り消しのほかで終わったら、残った字を捨てる
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { USER } from "../../../web/src/core/actor"
import { pagesOf } from "../../../web/src/core/book"
import { NO_CONTROL_CENTER } from "../../../web/src/core/def/action"
import type { ItemPage } from "../../../web/src/core/placed"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { inPlaceText, NO_DRAFT } from "../../../web/src/plugins/base"
import { HEADING, HEADING_WRITE } from "../../../web/src/plugins/items/box/heading"
import { HEADING_DRAFT, HEADING_WRITE_END } from "../../../web/src/plugins/items/box/heading-write"
import { CAPTION_WRITE, RATING_DRAFT, RATING_WRITE_COMMIT } from "../../../web/src/plugins/items/rating/commands"
import { RATING } from "../../../web/src/plugins/items/rating/rating"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { commandContext } from "../../../web/src/store/commands"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { drawingPage, testBook } from "../../lineup"
import { writeRich } from "../../rich-input"
import { savedRows, showFirstBook } from "../../support"

afterEach(cleanup)

const KINDS = [
  {
    name: "見出し",
    item: HEADING.id,
    prop: "text",
    label: "見出し",
    editing: HEADING_WRITE,
    draft: HEADING_DRAFT,
    end: HEADING_WRITE_END.id,
    commit: "Escape",
  },
  {
    name: "星の段階評価",
    item: RATING.id,
    prop: "caption",
    label: "字",
    editing: CAPTION_WRITE,
    draft: RATING_DRAFT,
    end: RATING_WRITE_COMMIT.id,
    commit: "Enter",
  },
] as const

function renderTwo(kind: (typeof KINDS)[number]) {
  const shape = (id: string, y: number, text: string) => ({
    id,
    item: kind.item,
    x: 40,
    y,
    props: { [kind.prop]: text },
  })
  const book = testBook("n1", "二つ", [
    drawingPage("p1", { title: "P", items: [shape("a", 40, "一"), shape("b", 240, "二")] }),
  ])
  const other = testBook("n2", "ほか", [drawingPage("p2", { title: "Q", items: [] })])
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    saved: savedRows([book, other]),
    lang: "ja",
    plugins: BUILTIN_UI,
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const open = (id: string) => act(() => store.actions.openBook("s1", id))
  open("n1")
  const input = () => document.querySelector<HTMLElement>(`[role="textbox"][aria-label="${kind.label}"]`)
  const texts = () =>
    (pagesOf(store.state.getState().books.n1!)[0] as ItemPage).items!.map(
      i => (i.props as Record<string, unknown>)[kind.prop],
    )
  const start = (id: string) =>
    act(() => {
      store.actions.select("s1", [id])
      store.actions.setEditing("s1", kind.editing)
    })
  const stop = () => act(() => store.actions.setEditing("s1", "none"))
  const write = (text: string) => act(() => writeRich(input()!, text))
  const commit = () => act(() => void fireEvent.keyDown(input()!, { key: kind.commit }))
  // ステージに残っている、物 id の下書き
  const drafted = (id: string) =>
    inPlaceText(
      commandContext(store.catalog.core, NO_CONTROL_CENTER, USER, store.state.getState(), "s1", kind.end)!,
      kind.draft,
      id,
    )
  const composeStart = () => act(() => void fireEvent.compositionStart(input()!))
  const composeEnd = () => act(() => void fireEvent.compositionEnd(input()!))
  return { open, input, texts, start, stop, write, commit, drafted, composeStart, composeEnd }
}

describe.each(KINDS)("$name を同じ紙に 2 つ置く", kind => {
  test.each(["a", "b"])("%s に続けて書いた字が消えず、確定すると書いた物だけに入る", id => {
    const { input, texts, start, write, commit } = renderTwo(kind)
    start(id)
    write("書")
    expect(input()?.textContent).toBe("書")
    write("書いた")
    expect(input()?.textContent).toBe("書いた")
    commit()
    expect(input()).toBeNull()
    expect(texts()).toEqual(id === "a" ? ["書いた", "二"] : ["一", "書いた"])
  })

  test("書いている途中でもう 1 つを押すと、書いた字が前の物に入り、次の物には混ざらない", () => {
    const { input, texts, start, write, commit } = renderTwo(kind)
    start("a")
    write("前の字")
    act(() => void fireEvent.pointerDown(document.querySelector('[data-item="b"]') ?? document.body))
    expect(texts()).toEqual(["前の字", "二"])
    start("b")
    expect(input()?.textContent).toBe("二")
    write("次の字")
    commit()
    expect(texts()).toEqual(["前の字", "次の字"])
  })

  test("確定・取り消しのほかで終わったら、残った字を捨て、書き直すと元の字から始まる", () => {
    const { input, texts, start, stop, write, drafted } = renderTwo(kind)
    start("a")
    write("捨てる字")
    expect(drafted("a")).toBe("捨てる字")
    stop()
    expect(drafted("a")).toBe(NO_DRAFT)
    start("a")
    expect(input()?.textContent).toBe("一")
    expect(texts()).toEqual(["一", "二"])
  })

  test("書いている途中で選びがもう 1 つへ直接移っても、前の字は次の物に入らず、戻っても残っていない", () => {
    const { input, start, write } = renderTwo(kind)
    start("a")
    write("途中の字")
    start("b")
    expect(input()?.textContent).toBe("二")
    start("a")
    expect(input()?.textContent).toBe("一")
    start("b")
    write("次")
    expect(input()?.textContent).toBe("次")
    start("a")
    expect(input()?.textContent).toBe("一")
  })

  test("書いている途中でほかのブックを開いて戻っても、残った字から始まらない", () => {
    const { open, input, start, stop, write } = renderTwo(kind)
    start("a")
    write("残る字")
    open("n2")
    open("n1")
    stop()
    start("a")
    expect(input()?.textContent).toBe("一")
  })

  test("書き始めの最初の字が変換でも、確定した字が書いた物に入る", () => {
    const { input, texts, start, write, commit, composeStart, composeEnd } = renderTwo(kind)
    start("b")
    composeStart()
    write("にほん")
    write("にほんご")
    composeEnd()
    expect(input()?.textContent).toBe("にほんご")
    commit()
    expect(texts()).toEqual(["一", "にほんご"])
  })
})
