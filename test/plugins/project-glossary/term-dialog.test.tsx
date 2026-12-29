// 用語を直すダイアログ: 直している間に別の窓がその用語を消しても、直すダイアログのまま残し、保存は断って足し直さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { pagesOf } from "../../../web/src/core/book"
import { backyardIdOf } from "../../../web/src/core/folders"
import { TERM_DIALOG } from "../../../web/src/plugins/project-glossary/dialogs"
import { PROJECT_GLOSSARY, termsOf } from "../../../web/src/plugins/project-glossary/glossary"
import { G, PROJECT_INFO } from "../../project-world"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { showFirstBook, worldRows } from "../../support"

afterEach(cleanup)

// 用語「口」を 1 つ持つ用語集と、その用語を直すダイアログ
function editing() {
  const store = renderScreen()
  const perform = store.actions.perform as unknown as (
    id: string,
    args: unknown,
    on?: object,
  ) => { ok: boolean; result: Record<string, string> }
  const rows = worldRows(SAMPLE_BOOKS)
  const yard = { folderRole: "backyard", id: backyardIdOf(PROJECT_INFO), backyard: PROJECT_INFO, lineup: [] }
  let project = ""
  act(() => {
    const world = { ...rows, folders: [...rows.folders, yard], settings: {} }
    store.receive(world as Parameters<typeof store.receive>[0], [])
    showFirstBook(store)
    project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string
    perform(G("glossary-switch"), { project, state: "on" })
  })
  const glossary = () => Object.values(store.state.getState().pages).find(p => p?.type === PROJECT_GLOSSARY.id)!
  const on = { page: glossary().id }
  let term = ""
  act(() => {
    term = perform(G("term-set"), { term: "口", meaning: "入口", category: "画面" }, on).result.id as string
    const book = Object.values(store.state.getState().books).find(b => b && pagesOf(b).some(p => p.id === on.page))!
    store.actions.openBook("s1", book.id)
    store.actions.openDialog("s1", TERM_DIALOG.id, { page: on.page, term })
  })
  const dialog = () => within(screen.getByRole("dialog", { name: "用語を直す" }))
  return {
    dialog,
    terms: () => termsOf(glossary() as unknown as Readonly<Record<string, unknown>>).map(t => t.term),
    value: (name: string) => (dialog().getByLabelText(name) as HTMLInputElement).value,
    write: (name: string, value: string) => fireEvent.change(dialog().getByLabelText(name), { target: { value } }),
    remove: () => act(() => void perform(G("term-remove"), { id: term }, on)),
  }
}

test("意味だけを書き直している間に用語が消えても、書いた物も書いていない物も残し、保存は断る", () => {
  const x = editing()
  x.write("意味", "書き直した")
  x.remove()
  expect(x.terms()).toEqual([])
  expect([x.value("用語"), x.value("意味")]).toEqual(["口", "書き直した"])
  fireEvent.click(x.dialog().getByRole("button", { name: "保存" }))
  expect(x.dialog().getByText("用語集にもうありません")).toBeTruthy()
  expect(x.terms()).toEqual([])
})

test("用語の名前を書き直している間に消えても、新しい用語として足さない", () => {
  const x = editing()
  x.write("用語", "入口")
  x.remove()
  fireEvent.click(x.dialog().getByRole("button", { name: "保存" }))
  expect(x.terms()).toEqual([])
})
