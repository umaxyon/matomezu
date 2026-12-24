// 郵便に添える物を書庫で選ぶ（library-attached-choose）: ページ・バインダ・ブックを選べて、選ぶと書庫を閉じ、書いていた郵便に添えて書くダイアログに戻る。
// 取消しても、書いていた郵便を書くダイアログに戻る

import { expect, test } from "bun:test"
import { recentBookScreen } from "../../../web/src/core/window"
import { LIBRARY_SCREEN } from "../../../web/src/plugins/base/library"
import { chooseLookOf } from "../../../web/src/plugins/base/library/choosing"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { DOCUMENTS } from "../../../web/src/plugins/base/library/system-folders"
import { DRAWING } from "../../../web/src/plugins/page-types/drawing/drawing"
import { settleIn, sizedStore } from "../../support"

const CHOOSE = "@matomezu/base:library-attached-choose"
const CHOOSE_PLACE = "@matomezu/base:library-choose-place"
const CHOOSE_CANCEL = "@matomezu/base:library-choose-cancel"
const WRITE = "@matomezu/base:outbox-letter-write"
const LETTER = { draft: "l1", addressee: "h1" }
const BACK = { command: "@matomezu/base:letter-write-on", args: LETTER }
const CHOOSING = { choose: "attached", from: "s1", ...BACK } as const

function setup() {
  const store = sizedStore()
  settleIn(store)
  const { state, actions } = store
  const command = actions.command as (at: string, id: string, ...args: unknown[]) => boolean
  const documents = Object.values(state.getState().folders).find(
    f => f.folderRole === "folder" && f.systemFolder === DOCUMENTS.id,
  )?.id as string
  const done = actions.perform("@matomezu/base:page-create", { type: DRAWING.id, folder: documents, title: "図" })
  const page = (done as unknown as { result: { page: string } }).result.page
  expect(actions.showBook("b1")).toBe(true)
  const stage = recentBookScreen(state.getState().window)?.stages.current as string
  const library = () => state.getState().window.screens.find(s => s.def === LIBRARY_SCREEN.id)?.id
  expect(command(stage, CHOOSE, BACK)).toBe(true)
  return { state, command, documents, page, library, screen: library() as string }
}

test("選ぶと書庫を閉じ、書いていた郵便と選んだ物を渡して書くダイアログを開く", () => {
  const { state, command, page, library, screen } = setup()
  expect(command(screen, CHOOSE_PLACE, { entry: page })).toBe(true)
  expect(library()).toBeUndefined()
  expect(state.getState().dialog).toMatchObject({ id: WRITE, args: { ...LETTER, entry: page } })
})

test("［取消］で書庫を閉じ、書いていた郵便を書くダイアログに戻る", () => {
  const { state, command, library, screen } = setup()
  expect(command(screen, CHOOSE_CANCEL)).toBe(true)
  expect(library()).toBeUndefined()
  expect(state.getState().dialog).toMatchObject({ id: WRITE, args: LETTER })
})

test("書庫の画面から選び始めたなら、書庫を閉じずにそこで書くダイアログを開く", () => {
  const { state, command, page, library, screen } = setup()
  expect(command(screen, CHOOSE, BACK)).toBe(true)
  expect(command(library() as string, CHOOSE_PLACE, { entry: page })).toBe(true)
  expect(library()).toBe(screen)
  expect(state.getState().dialog).toMatchObject({ id: WRITE, screen, args: { ...LETTER, entry: page } })
})

test("ページとブックは選べる。フォルダは選べず、中へ入る", () => {
  const { state, documents, page } = setup()
  const look = (id: string) =>
    chooseLookOf(
      state.getState().folders,
      CHOOSING,
      id,
      NOTHING_SHOWN,
      () => undefined,
      () => true,
    )
  expect(look(page).chosen).toEqual({ attached: page, choosing: CHOOSING })
  expect(look("b1").chosen).toEqual({ attached: "b1", choosing: CHOOSING })
  expect(look(documents)).toEqual({ chosen: undefined, enters: true })
})
