// 複製のコマンド（ページタブの page-duplicate・binder-duplicate と書庫の library-entry-duplicate）は、複製を名乗るタイプ（duplicatesPages）のページ・バインダでだけ出す

import { expect, test } from "bun:test"
import type { CommandId } from "../../../web/src/core/catalog"
import { PAGE_DUPLICATE_COMMAND } from "../../../web/src/plugins/base/pages/commands"
import { isShown } from "../../../web/src/store/commands"
import { NO_OUTSIDE_BINDER } from "../../../web/src/store/commands/def"
import { MARKDOWN, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, newStore } from "../../support"

const QUESTION = "@matomezu/question:question"

// クエスチョンのページ（まとまるタイプなので、バインダに入れる）
const question = (id: string) => testPage(QUESTION as never, id, { title: id, question: "問い" } as never)

function setup() {
  const book = testBook("b1", "本", [
    testPage(MARKDOWN, "m1", { title: "文" }),
    testBinder("n1", "発表", SLIDE, testPage(SLIDE, "m2", { title: "表紙" })),
    testBinder("n2", "問いの束", QUESTION as never, question("q1"), question("q2")),
  ])
  const store = newStore({ books: [book] })
  const { state } = store
  const screens = state.getState().window.screens
  const stage = screens.flatMap(s => s.stages?.stages ?? [])[0]?.id as string
  const center = screens.find(s => s.stages === undefined)?.id as string
  const shown = (at: string, id: string, arg: unknown) =>
    isShown(store, state.getState(), at, `@matomezu/base:${id}` as CommandId, arg)
  return { stage, center, shown }
}

test("クエスチョンは複製を名乗らない（このテストの前提）", () => {
  expect(CORE_CATALOG.pageTypes.get(QUESTION)?.duplicatesPages).toBeUndefined()
  expect(CORE_CATALOG.pageTypes.get(MARKDOWN)?.duplicatesPages).toBe(true)
})

test("ページタブの右クリック: 複製を名乗るタイプのページ・バインダにだけ「複製」を出す", () => {
  const { stage, shown } = setup()
  expect(shown(stage, "page-duplicate", { page: "m1" })).toBe(true)
  expect(shown(stage, "page-duplicate", { page: "m2" })).toBe(true)
  expect(shown(stage, "page-duplicate", { page: "q1" })).toBe(false)
  expect(shown(stage, "page-duplicate", { page: "q2" })).toBe(false)
  expect(shown(stage, "binder-duplicate", { binder: "n1" })).toBe(true)
  expect(shown(stage, "binder-duplicate", { binder: "n2" })).toBe(false)
})

test("書庫の行の右クリック: 複製を名乗るタイプのページ・バインダにだけ「複製」を出す。ブックは中を見ずに出す", () => {
  const { center, shown } = setup()
  expect(shown(center, "library-entry-duplicate", { entry: "m1" })).toBe(true)
  expect(shown(center, "library-entry-duplicate", { entry: "n1" })).toBe(true)
  expect(shown(center, "library-entry-duplicate", { entry: "q1" })).toBe(false)
  expect(shown(center, "library-entry-duplicate", { entry: "q2" })).toBe(false)
  expect(shown(center, "library-entry-duplicate", { entry: "n2" })).toBe(false)
  expect(shown(center, "library-entry-duplicate", { entry: "b1" })).toBe(true)
})

test("台帳に無いタイプのページでは、落ちずに「複製」を出さない", () => {
  const accepts = PAGE_DUPLICATE_COMMAND.accepts as (ctx: unknown, args: unknown) => boolean
  const book = testBook("b1", "本", [testPage("@ex/gone:page" as never, "x1")])
  const ctx = { catalog: CORE_CATALOG, book, outsideBinder: NO_OUTSIDE_BINDER }
  expect(accepts(ctx, { page: "x1" })).toBe(false)
})
