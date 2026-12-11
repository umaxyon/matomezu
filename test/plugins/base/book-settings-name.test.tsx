// 基本設定のダイアログのブックのタブの名前: バックヤードのブック（ワーカーブック）は書けない文字で、書庫のブックは入力Formで出す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { HOME_ID } from "../../../web/src/core/folders"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { roomKey, YARD } from "../../backyard"
import { drawingPage, testBook } from "../../lineup"
import { showFirstBook, worldRows } from "../../support"

afterEach(cleanup)

const BOOK = testBook("b1", "M-0626", [drawingPage("p1")])

// worker: ブック b1 を tickets-history に置く（でなければ書庫の家に置く）。基本設定のダイアログをブックのタブで開いて返す
function openBookTab(worker: boolean): HTMLElement {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const rows = worldRows([BOOK])
  const folders = worker
    ? [
        ...rows.folders.map(f => ((f as { id: string }).id === HOME_ID ? { ...(f as object), lineup: [] } : f)),
        {
          folderRole: "backyard",
          id: YARD,
          backyard: TICKETS_HISTORY.id,
          lineup: [{ kind: "book", id: "b1", workKey: roomKey("r1") }],
        },
      ]
    : rows.folders
  act(() => store.receive({ pages: rows.pages, folders, settings: {}, records: {} }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.contextMenu(screen.getByRole("img", { name: "紙" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "基本設定…" }))
  const dialog = screen.getByRole("dialog", { name: "基本設定" })
  fireEvent.click(within(dialog).getByRole("tab", { name: "ブック" }))
  return dialog
}

test("ワーカーブックの名前は、入力Formでなく書けない文字で出す", () => {
  const dialog = openBookTab(true)
  expect(within(dialog).queryByRole("textbox", { name: "名前" })).toBeNull()
  expect(within(dialog).getByText("M-0626")).toBeTruthy()
})

test("書庫のブックの名前は入力Formで出す", () => {
  const dialog = openBookTab(false)
  expect((within(dialog).getByRole("textbox", { name: "名前" }) as HTMLInputElement).value).toBe("M-0626")
})
