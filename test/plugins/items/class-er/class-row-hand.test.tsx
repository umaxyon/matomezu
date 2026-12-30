// クラスの行のダブルクリック: 選択の道具の間は行の編集のダイアログが開き、ハンドの道具（紙をずらす）の間は開かない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import { ATTR_ITEM } from "../../../../web/src/plugins/items/class-er/model"
import { drawingPage, testBook } from "../../../lineup"
import { renderScreen } from "../../../screen"
import { savedRows } from "../../../support"

afterEach(cleanup)

test("ハンドの道具の間は、行をダブルクリックしても行の編集を開かない", () => {
  const book = testBook("n1", "クラス", [
    drawingPage("p1", {
      items: [
        {
          id: "c1",
          item: "@matomezu/class-er:shape-class",
          x: 40,
          y: 40,
          w: 240,
          props: { name: "Bird", stereotype: "", abstract: false },
          attrs: [
            {
              id: "r1",
              item: ATTR_ITEM,
              props: { name: "wing", type: "int", access: "public", static: false },
            },
          ],
          ops: [],
        },
      ],
    }),
  ])
  const store = renderScreen({ books: [], saved: savedRows([book]) })
  act(() => store.actions.openBook("s1", "n1"))
  const row = () => document.querySelector<HTMLElement>('[data-row="r1"]')!
  act(() => store.actions.setTool("s1", "@matomezu/base:hand"))
  fireEvent.doubleClick(row())
  expect(screen.queryByRole("dialog")).toBeNull()
  act(() => store.actions.setTool("s1", "@matomezu/base:select"))
  fireEvent.doubleClick(row())
  expect(screen.getByRole("dialog")).toBeTruthy()
})
