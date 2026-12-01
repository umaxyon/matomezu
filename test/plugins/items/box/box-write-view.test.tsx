// 箱のブロックをその場で書く: ダブルクリック・Enter・＋文追加・置いたときに書き始め、Escape で書いた字のまま終え、Tab・Shift+Tab で巡る。
// 書いている間は下書きで箱を描き（下の形を押して見せる）、収まらない字は受け付けない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { pagesOf } from "../../../../web/src/core/book"
import type { ItemPage } from "../../../../web/src/core/placed"
import { pageWithDraft } from "../../../../web/src/core/shown-draft"
import { editingDraftOf, editingOf, NO_EDITING_DRAFT } from "../../../../web/src/core/stage"
import { screenOf } from "../../../../web/src/core/window"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { PLACE_OFFSET } from "../../../../web/src/plugins/base"
import { NEW_NOTE } from "../../../../web/src/plugins/base/note/panel-id"
import { RIGHT_SIDE_PANEL_STATE } from "../../../../web/src/plugins/base/right-side-panel/state"
import { ADDED_WRITE, BLOCK_WRITE, PLACED_WRITE } from "../../../../web/src/plugins/items/box/box"
import { settledDraft } from "../../../../web/src/plugins/paper/placing/draft"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { blocksOf, NEST_BOX } from "../../../boxes"
import { drawingPage, testBook } from "../../../lineup"
import { placedOf, savedRows, showFirstBook } from "../../../support"
import { writeRich } from "../../../ui/rich-input"

afterEach(cleanup)

type Shown = { id: string; x: number; y: number; w?: number; h?: number; blocks?: { id: string; text: string }[] }

function renderBox(items: readonly object[] = []) {
  const book = testBook("n1", "箱", [
    drawingPage("p1", {
      title: "P",
      items: [
        { id: "a", item: NEST_BOX, x: 40, y: 40, w: 200, h: 60, props: {}, blocks: blocksOf("a", "一", "二") },
        ...items,
      ],
    }),
  ])
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    saved: savedRows([book]),
    lang: "ja",
    plugins: BUILTIN_UI,
  })
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => store.actions.openBook("s1", "n1"))
  const stage = () => screenOf(store.state.getState().window).stages[0]!
  const page = () => pagesOf(store.state.getState().books.n1!)[0]! as ItemPage
  const shape = (id: string) => page().items!.find(i => i.id === id) as unknown as Shown
  const texts = (id = "a") => (shape(id)?.blocks ?? []).map(b => b.text)
  const input = () => document.querySelector<HTMLElement>('[aria-label="ブロックを書く"]')
  const block = (id: string) => document.querySelector<HTMLElement>(`[data-block="${id}"]`)!
  const key = (k: string, shift = false) => act(() => void fireEvent.keyDown(input()!, { key: k, shiftKey: shift }))
  const write = (text: string) => act(() => writeRich(input()!, text))
  return { store, stage, page, shape, texts, input, block, key, write }
}

test("ブロックをダブルクリックすると、そのブロックを書く。Escape で書いた字のまま終え、ブロックを選んだまま", () => {
  const { stage, texts, input, block, key, write } = renderBox()
  expect(input()).toBeNull()
  act(() => void fireEvent.doubleClick(block("a-b1")))
  expect(stage().selection).toEqual(["a-b1"])
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
  expect(input()?.textContent).toBe("二")
  write("二つ目")
  key("Escape")
  expect(texts()).toEqual(["一", "二つ目"])
  expect(editingOf(stage())).toBe("none")
  expect(stage().selection).toEqual(["a-b1"])
  expect(input()).toBeNull()
})

test("ブロックを選んで Enter を押すと書き始める。箱だけを選んでいるときの Enter は何もしない", () => {
  const { store, stage, input, block } = renderBox()
  act(() => store.actions.select("s1", ["a"]))
  const list = block("a-b0").parentElement!
  list.focus()
  act(() => void fireEvent.keyDown(list, { key: "Enter" }))
  expect(editingOf(stage())).toBe("none")
  act(() => store.actions.select("s1", ["a-b0"]))
  act(() => void fireEvent.keyDown(list, { key: "Enter" }))
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
  expect(input()?.textContent).toBe("一")
})

test("Tab で書いた字のまま次のブロックへ、最後からは最初へ移る。Shift+Tab は前へ、最初からは最後へ", () => {
  const { stage, texts, block, key, write } = renderBox()
  act(() => void fireEvent.doubleClick(block("a-b1")))
  write("X")
  key("Tab")
  expect(texts()).toEqual(["一", "X"])
  expect(stage().selection).toEqual(["a-b0"])
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
  write("Y")
  key("Tab", true)
  expect(texts()).toEqual(["Y", "X"])
  expect(stage().selection).toEqual(["a-b1"])
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
})

test("書いて空にしたブロックは消え、箱を選ぶ", () => {
  const { stage, texts, block, key, write } = renderBox()
  act(() => void fireEvent.doubleClick(block("a-b0")))
  write("")
  key("Escape")
  expect(texts()).toEqual(["二"])
  expect(stage().selection).toEqual(["a"])
})

test("＋文追加で一番下に足すブロックを書き、書けば足して箱を選んだまま。空のまま終えれば何も足さない", () => {
  const { store, stage, texts, input, key, write } = renderBox()
  act(() => store.actions.select("s1", ["a"]))
  const add = () => fireEvent.click([...document.querySelectorAll("button")].find(b => b.textContent === "＋文追加")!)
  act(() => void add())
  expect(editingOf(stage())).toBe(ADDED_WRITE)
  expect(input()).not.toBeNull()
  key("Escape")
  expect(texts()).toEqual(["一", "二"])
  act(() => store.actions.select("s1", ["a"]))
  act(() => void add())
  write("三")
  key("Escape")
  expect(texts()).toEqual(["一", "二", "三"])
  expect(stage().selection).toEqual(["a"])
})

test("書いている間は、書いている字で箱を伸ばした下書きを描き、下の形を押して見せる。書き終えたページは、その見え方と同じ", () => {
  const below = { id: "c", item: NEST_BOX, x: 40, y: 120, w: 200, h: 60, props: {}, blocks: blocksOf("c", "下") }
  const { store, stage, page, shape, block, key, write } = renderBox([below])
  act(() => void fireEvent.doubleClick(block("a-b1")))
  write("二\n二\n二\n二\n二")
  const draft = editingDraftOf(stage())
  expect(draft).not.toBe(NO_EDITING_DRAFT)
  expect(shape("a").h).toBe(60) // データは変えない
  const shown = settledDraft(store.catalog.core, page(), pageWithDraft(page(), draft as never))
  const grown = shown.items!.find(i => i.id === "a") as unknown as Shown
  const pushed = shown.items!.find(i => i.id === "c") as unknown as Shown
  expect(grown.h!).toBeGreaterThan(60)
  expect(pushed.y).toBeGreaterThan(120)
  key("Escape")
  expect(shape("a")).toMatchObject({ h: grown.h, blocks: grown.blocks })
  expect(shape("c").y).toBe(pushed.y)
})

test("箱が紙に収まらなくなる字は受け付けない", () => {
  const { stage, texts, input, block, key, write } = renderBox()
  act(() => void fireEvent.doubleClick(block("a-b1")))
  write(Array.from({ length: 200 }, () => "行").join("\n"))
  expect(input()?.textContent).toBe("二")
  key("Escape")
  expect(texts()).toEqual(["一", "二"])
  expect(editingOf(stage())).toBe("none")
})

test("箱を置くと、選んで最初のブロックを書き始める。何も書かずに終えると箱は残らず、元に戻すのは置く前", async () => {
  const { store, stage, page, texts, input, key, write } = renderBox()
  const place = () => {
    act(() => store.actions.togglePlacing("s1", NEST_BOX))
    const p = placedOf(stage())
    const at = { x: 300, y: 300 }
    const pointer = { x: p.x + at.x * p.zoom + PLACE_OFFSET.x, y: p.y + at.y * p.zoom + PLACE_OFFSET.y }
    act(() => void store.actions.command("s1", "@matomezu/paper:paper-place", pointer))
    return stage().selection[0]!
  }
  const steps = () => act(async () => {}) // 画面の履歴の段を閉じる
  const placed = place()
  await steps()
  expect(page().items).toHaveLength(2)
  expect(editingOf(stage())).toBe(PLACED_WRITE)
  expect(input()).not.toBeNull()
  key("Escape")
  expect(page().items).toHaveLength(1)
  expect(page().items!.some(i => i.id === placed)).toBe(false)
  await steps()
  const again = place()
  await steps()
  write("新しい")
  key("Escape")
  await steps()
  expect(texts(again)).toEqual(["新しい"])
  expect(stage().selection).toEqual([again]) // 置いた箱を選んだまま
  act(() => void store.actions.command("s1", "@matomezu/base:undo"))
  expect(page().items).toHaveLength(1) // 置いたのと書いたのは 1 段
})

const bar = (name: string) => document.querySelector(`[role="toolbar"][aria-label="${name}"]`)

// ブロックのバーの横の寄せで label を選ぶ
function pickAlign(label: string) {
  const align = bar("ブロックを変える")!.querySelector<HTMLElement>('[aria-label="横の寄せ"]')!
  act(() => void fireEvent.click(align))
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(b =>
    b.textContent?.includes(label),
  )!
  act(() => void fireEvent.click(item))
}

test("＋文追加で書いている間は、箱のバーの代わりに足すブロックのバーを出す。横の寄せは押しても書き続け、選んだ寄せで足す", () => {
  const { store, stage, shape, input, key, write } = renderBox()
  act(() => store.actions.select("s1", ["a"]))
  expect(bar("ボックスを変える")).not.toBeNull()
  act(() => void fireEvent.click([...document.querySelectorAll("button")].find(b => b.textContent === "＋文追加")!))
  expect(bar("ボックスを変える")).toBeNull()
  expect(bar("ブロックを変える")).not.toBeNull()
  write("三")
  const align = bar("ブロックを変える")!.querySelector<HTMLElement>('[aria-label="横の寄せ"]')!
  expect(fireEvent.mouseDown(align)).toBe(false) // 焦点を移さない
  act(() => void fireEvent.click(align))
  const center = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(b =>
    b.textContent?.includes("中央"),
  )!
  expect(fireEvent.mouseDown(center)).toBe(false)
  act(() => void fireEvent.click(center))
  expect(editingOf(stage())).toBe(ADDED_WRITE)
  expect(input()).not.toBeNull()
  key("Escape")
  const added = (shape("a").blocks ?? []).at(-1) as { text: string; align?: string }
  expect(added.text).toBe("三")
  expect(added.align).toBe("center")
  // 次の＋文追加は左から
  act(() => store.actions.select("s1", ["a"]))
  act(() => void fireEvent.click([...document.querySelectorAll("button")].find(b => b.textContent === "＋文追加")!))
  write("四")
  key("Escape")
  expect(((shape("a").blocks ?? []).at(-1) as { align?: string }).align).toBe("left")
  // 書き終えるコマンドを通らずにやめても、選んだ寄せは残らない
  act(() => store.actions.select("s1", ["a"]))
  act(() => void fireEvent.click([...document.querySelectorAll("button")].find(b => b.textContent === "＋文追加")!))
  pickAlign("右")
  act(() => store.actions.setEditing("s1", "none"))
  act(() => store.actions.select("s1", ["a"]))
  act(() => void fireEvent.click([...document.querySelectorAll("button")].find(b => b.textContent === "＋文追加")!))
  write("五")
  key("Escape")
  expect(((shape("a").blocks ?? []).at(-1) as { align?: string }).align).toBe("left")
})

test("今あるブロックを書いている間に字を打ってから横の寄せを替えると、書き続けたまま寄せがすぐ変わる", () => {
  const { stage, shape, input, block, key, write } = renderBox()
  act(() => void fireEvent.doubleClick(block("a-b1")))
  write("二つ目")
  pickAlign("右")
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
  expect(input()).not.toBeNull()
  expect(block("a-b1").getAttribute("data-align")).toBe("right")
  key("Escape")
  const written = (shape("a").blocks ?? []).find(b => b.id === "a-b1") as { text: string; align?: string }
  expect(written).toMatchObject({ text: "二つ目", align: "right" })
})

test("伝言を書いている間（選択に従う右サイドパネルが開いている間）は、箱とブロックのバーを出さない。Mod で押したブロックはそのまま選ぶ", () => {
  const { store, stage, block } = renderBox()
  act(() => store.actions.select("s1", ["a"]))
  expect(bar("ボックスを変える")).not.toBeNull()
  const open = (anchors: string[]) =>
    act(() =>
      store.setPluginState(RIGHT_SIDE_PANEL_STATE.id, "s1", {
        widget: "@matomezu/base:note-panel",
        subject: NEW_NOTE,
        anchors,
        current: anchors[0]!,
        book: "n1",
        page: "p1",
      }),
    )
  open(["a"])
  expect(bar("ボックスを変える")).toBeNull()
  act(() => store.actions.select("s1", ["a-b0"]))
  open(["a-b0"])
  expect(bar("ブロックを変える")).toBeNull()
  // Mod で押したブロックは、箱に置き換えずにそのまま足す・外す
  const modPress = (id: string) =>
    act(() => void fireEvent.pointerDown(block(id), { button: 0, pointerId: 1, ctrlKey: true, metaKey: true }))
  modPress("a-b1")
  expect(stage().selection).toEqual(["a-b0", "a-b1"])
  modPress("a-b0")
  expect(stage().selection).toEqual(["a-b1"])
})

test("ブロックのバーの 1 行を押すと、書いている間でも書き続けたまま 1 行になる。1 行のブロックの Enter は書き終え、もう 1 度押すと折り返すに戻る", () => {
  const { store, stage, shape, input, block, key, write } = renderBox()
  act(() => void fireEvent.doubleClick(block("a-b1")))
  const one = () => bar("ブロックを変える")!.querySelector<HTMLElement>('[aria-label="1 行"]')!
  expect(one().getAttribute("aria-pressed")).toBe("false")
  expect(fireEvent.mouseDown(one())).toBe(false) // 焦点を移さない
  act(() => void fireEvent.click(one()))
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
  expect(input()!.getAttribute("aria-multiline")).toBe("false")
  expect(one().getAttribute("aria-pressed")).toBe("true")
  write("二つ目")
  key("Enter")
  expect(input()).toBeNull()
  expect((shape("a").blocks ?? []).find(b => b.id === "a-b1")).toMatchObject({ text: "二つ目", lines: "single" })
  act(() => store.actions.select("s1", ["a-b1"]))
  act(() => void fireEvent.click(one()))
  expect((shape("a").blocks ?? []).find(b => b.id === "a-b1")).not.toHaveProperty("lines")
})

test("＋文追加で書いている間に 1 行を押すと、書いた改行は ↵ の印で見せて残し、1 行のブロックを足す", () => {
  const { store, shape, input, write, key } = renderBox()
  act(() => store.actions.select("s1", ["a"]))
  act(() => void fireEvent.click([...document.querySelectorAll("button")].find(b => b.textContent === "＋文追加")!))
  write("三\n四")
  act(() => void fireEvent.click(bar("ブロックを変える")!.querySelector<HTMLElement>('[aria-label="1 行"]')!))
  expect(input()!.getAttribute("aria-multiline")).toBe("false")
  expect(input()!.textContent).toBe("三↵四")
  expect(input()!.querySelectorAll("[data-newline]")).toHaveLength(1)
  key("Enter")
  expect((shape("a").blocks ?? []).at(-1)).toMatchObject({ text: "三\n四", lines: "single" })
})

test("折り返すブロックを書いている間の Enter は改行で、書き終えない。書いている間に 1 行にして戻しても、改行はそのまま", () => {
  const { stage, input, block, key, write } = renderBox()
  act(() => void fireEvent.doubleClick(block("a-b1")))
  write("上\n下")
  key("Enter")
  expect(editingOf(stage())).toBe(BLOCK_WRITE)
  expect(input()).not.toBeNull()
  const one = () => bar("ブロックを変える")!.querySelector<HTMLElement>('[aria-label="1 行"]')!
  act(() => void fireEvent.click(one()))
  act(() => void fireEvent.click(one()))
  expect(input()!.getAttribute("aria-multiline")).toBe("true")
  expect(input()!.textContent).toBe("上\n下")
})
