// チケットに付けるタグの一覧（TagPicker）の閉じ方: 外を押すか Esc で閉じ、その Esc は窓のキーの受け口へ渡さない
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import type { TagRecord } from "../../../web/src/plugins/taskboard/board/shown"
import { TagPicker } from "../../../web/src/plugins/taskboard/ticket-screen/TagPicker"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const tag = (id: string, name: string): TagRecord => ({ id, name, color: "danger", enabled: true, prompt: "" })

function setup() {
  const instance = createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER, lang: "en" })
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <TagPicker tags={[tag("a", "Bug")]} choices={[tag("b", "UI")]} canEdit onChange={() => {}} />
    </MatomezuProvider>,
  )
  const add = screen.getByRole("button", { name: "Attach a tag" })
  return { add, list: () => screen.queryByRole("dialog", { name: "Attach a tag" }) }
}

test("タグの一覧は、中を押しても閉じず、外を押すと閉じる", () => {
  const { add, list } = setup()
  fireEvent.click(add)
  fireEvent.pointerDown(screen.getByRole("button", { name: "UI" }))
  expect(list()).not.toBeNull()
  fireEvent.pointerDown(document.body)
  expect(list()).toBeNull()
})

test("タグの一覧を閉じる Esc は窓のキーの受け口へ届かず、閉じたあとの Esc は届く", () => {
  const { add, list } = setup()
  const keys: string[] = []
  const heard = (e: KeyboardEvent) => keys.push(e.key)
  window.addEventListener("keydown", heard)
  try {
    fireEvent.click(add)
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(list()).toBeNull()
    expect(keys).toEqual([])
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(keys).toEqual(["Escape"])
  } finally {
    window.removeEventListener("keydown", heard)
  }
})
