// リストの行を足す「＋」: 項目 addButton で隠す（行が 0 のリストには出す）。行のメニューの「下に行を追加」は、その行のすぐ下に足すダイアログを開く
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { LIST_ADD_ROW_BELOW } from "../../../../web/src/plugins/items/list/commands"
import { LIST, ROW_ADD_DIALOG } from "../../../../web/src/plugins/items/list/list"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../../web/src/plugins/ui"
import { createMatomezu } from "../../../../web/src/store/create"
import { MatomezuProvider } from "../../../../web/src/ui/store-context"
import { WindowRoot } from "../../../../web/src/ui/WindowRoot"
import { drawingPage, testBook } from "../../../lineup"
import { savedRows, showFirstBook } from "../../../support"

afterEach(cleanup)

const LOOK = {
  caption: "L",
  captionAlign: "center",
  checklist: false,
  zebra: false,
  checkedGray: false,
  checkedOrder: "none",
}
const rows = (id: string, ...captions: string[]) =>
  captions.map((caption, i) => ({
    id: `${id}-r${i}`,
    item: "list.row",
    props: { caption, rule: true, body: "", captionAlign: "left", bodyAlign: "left" },
  }))
const list = (id: string, x: number, addButton: boolean | undefined, children: unknown[]) => ({
  id,
  item: LIST.id,
  x,
  y: 40,
  w: 240,
  h: 200,
  props: { ...LOOK, ...(addButton === undefined ? {} : { addButton }) },
  children,
})

function renderLists() {
  const book = testBook("n1", "リスト", [
    drawingPage("p1", {
      title: "P",
      items: [
        list("shown", 40, undefined, rows("shown", "一")),
        list("hidden", 300, false, rows("hidden", "一", "二")),
        list("empty", 560, false, []),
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
  return store
}

const addButtonOf = (id: string) =>
  document.querySelector(`[data-list-rows="${id}"]`)?.parentElement?.querySelector('button[aria-label="行の追加"]') ??
  null

test("addButton を切ったリストは「＋」を出さない。項目が無ければ出す。行が 0 のリストには切っていても出す", () => {
  renderLists()
  expect(addButtonOf("shown")).not.toBeNull()
  expect(addButtonOf("hidden")).toBeNull()
  expect(addButtonOf("empty")).not.toBeNull()
})

test("「下に行を追加」は、その行のすぐ下（次の行の前）に足すダイアログを開く。最後の行なら最後に足す", () => {
  const store = renderLists()
  act(() => {
    store.actions.command("s1", LIST_ADD_ROW_BELOW.id, { list: "hidden", row: "hidden-r0" })
  })
  expect(store.state.getState().dialog).toMatchObject({
    id: ROW_ADD_DIALOG.id,
    args: { page: "p1", list: "hidden", before: "hidden-r1" },
  })
  act(() => store.actions.closeDialog())
  act(() => {
    store.actions.command("s1", LIST_ADD_ROW_BELOW.id, { list: "hidden", row: "hidden-r1" })
  })
  const dialog = store.state.getState().dialog as { args: Record<string, unknown> }
  expect(dialog.args).toEqual({ page: "p1", list: "hidden" })
})
