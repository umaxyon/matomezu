// ツリーで追う（plugins/base/library/reveal-opened.ts）: 開いている物の行と、選んだ行・開いている物の行まで開き足したときの書庫の画面の値

import { expect, test } from "bun:test"
import { HOME_ID, TRASH_ID } from "../../../web/src/core/folders"
import { NOTHING_OPENED, type Opened } from "../../../web/src/core/stage"
import { FOLDER_CREATE } from "../../../web/src/plugins/base/library/entry-move"
import {
  openedKeyOf,
  openedRowOf,
  revealedOf,
  viewedUnfoldedOf,
} from "../../../web/src/plugins/base/library/reveal-opened"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { arrivedAt } from "../../../web/src/plugins/base/library/tree"
import { DRAWING, drawingPage, testBinder } from "../../lineup"
import { libraryWith, newStore } from "../../support"

// 開いている物（ツリーの行を決めるのに使うところだけ）
const pageIn = (outermost: Opened["outermost"], page: string) => ({ kind: "page", outermost, page }) as Opened
const bookOnly = (book: string) => ({ kind: "none", outermost: { kind: "book", id: book } }) as Opened

// 書庫ホームの下にフォルダ「仕事」を作り、ブック b2 をそこへ移した書庫
function inFolder() {
  const store = newStore()
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean; result?: unknown }
  const folder = (perform(FOLDER_CREATE.id, { title: "仕事", into: HOME_ID }).result as { folder: string }).folder
  expect(perform("@matomezu/base:entry-move", { entry: "b2", into: folder }).ok).toBe(true)
  return { folders: store.state.getState().folders, folder }
}

test("ブックの中のページを開いていれば、そのページの行。ツリーはそこまでの道を開く", () => {
  const { folders, folder } = inFolder()
  const opened = pageIn({ kind: "book", id: "b2" }, "b2-p1")
  expect(openedRowOf(folders, opened, NOTHING_SHOWN)).toEqual({ id: "b2-p1", holder: "b2", holds: false })
  expect(revealedOf(folders, opened, NOTHING_SHOWN, [])).toEqual({
    row: "b2-p1",
    unfolded: [HOME_ID, folder, "b2"],
  })
})

test("ページの無いブックだけを開いていれば、ブックの行。ブックは中を出せる行なので、ツリーはブックの中まで開く", () => {
  const { folders, folder } = inFolder()
  expect(openedRowOf(folders, bookOnly("b2"), NOTHING_SHOWN)).toEqual({ id: "b2", holder: folder, holds: true })
  expect(revealedOf(folders, bookOnly("b2"), NOTHING_SHOWN, [])).toEqual({
    row: "b2",
    unfolded: [HOME_ID, folder, "b2"],
  })
})

test("ツリーで中を出していたほかのフォルダは、開いたまま", () => {
  const { folders, folder } = inFolder()
  expect(revealedOf(folders, pageIn({ kind: "book", id: "b2" }, "b2-p1"), NOTHING_SHOWN, ["other"])).toEqual({
    row: "b2-p1",
    unfolded: ["other", HOME_ID, folder, "b2"],
  })
})

test("書庫で選んだ行へ移るとき、unfolds なら行そのものの中も出し、そうでなければ道だけを開く", () => {
  const { folders, folder } = inFolder()
  const row = { id: "b2", holder: folder, holds: false }
  expect(arrivedAt(folders, row, [], NOTHING_SHOWN, true)).toEqual({
    folder,
    picked: "b2",
    unfolded: [HOME_ID, folder, "b2"],
  })
  expect(arrivedAt(folders, row, [], NOTHING_SHOWN, false)).toEqual({
    folder,
    picked: "b2",
    unfolded: [HOME_ID, folder],
  })
})

test("開いている物を見分ける文字は、ステージエントリと中で開いている物で決まり、何も開いていなければ無い", () => {
  expect(openedKeyOf(pageIn({ kind: "book", id: "b2" }, "b2-p1"))).toBe("book:b2:b2-p1")
  expect(openedKeyOf(bookOnly("b2"))).toBe("book:b2:")
  expect(openedKeyOf(NOTHING_OPENED)).toBeUndefined()
})

test("ブックの外のバインダの中のページは、そのバインダの下の行。ブックの外のページは、それを入れているフォルダの下の行", () => {
  const { folders } = libraryWith([], [drawingPage("o1"), testBinder("n1", "束", DRAWING, drawingPage("n1p"))])
  expect(revealedOf(folders, pageIn({ kind: "binder", id: "n1" }, "n1p"), NOTHING_SHOWN, [])).toEqual({
    row: "n1p",
    unfolded: [HOME_ID, "n1"],
  })
  expect(revealedOf(folders, pageIn({ kind: "page", id: "o1" }, "o1"), NOTHING_SHOWN, [])).toEqual({
    row: "o1",
    unfolded: [HOME_ID],
  })
})

test("何も開いていない・書庫に置き場所の無い物を開いていれば、行は無い", () => {
  const { folders } = inFolder()
  expect(revealedOf(folders, NOTHING_OPENED, NOTHING_SHOWN, [])).toBeUndefined()
  expect(revealedOf(folders, bookOnly("no-such-book"), NOTHING_SHOWN, [])).toBeUndefined()
})

test("中身の一覧でブックの中のページを選んでいれば、そのページの行までの閉じた道を開く。ほかのフォルダは開いたまま", () => {
  const { folders, folder } = inFolder()
  const viewed = { opened: "b2", picked: { id: "b2-p1", holds: false } }
  expect(viewedUnfoldedOf(folders, viewed, NOTHING_SHOWN, [HOME_ID, "other"])).toEqual([HOME_ID, "other", folder, "b2"])
})

test("選んだ行が中を出せる行なら、その行の中も開く。何も選んでいなければ、開いているフォルダの行までで、その中は開かない", () => {
  const { folders, folder } = inFolder()
  const book = { opened: folder, picked: { id: "b2", holds: true } }
  expect(viewedUnfoldedOf(folders, book, NOTHING_SHOWN, [HOME_ID])).toEqual([HOME_ID, folder, "b2"])
  const none = { opened: "b2", picked: undefined }
  expect(viewedUnfoldedOf(folders, none, NOTHING_SHOWN, [HOME_ID])).toEqual([HOME_ID, folder])
})

test("もう開いていれば、同じ物を返す。ゴミ箱の中の物を選んでも、ゴミ箱の中は開かない", () => {
  const { folders, folder } = inFolder()
  const now = [HOME_ID, folder, "b2"]
  const page = { opened: "b2", picked: { id: "b2-p1", holds: false } }
  expect(viewedUnfoldedOf(folders, page, NOTHING_SHOWN, now)).toBe(now)
  const trashed = { opened: TRASH_ID, picked: { id: "gone", holds: true } }
  expect(viewedUnfoldedOf(folders, trashed, NOTHING_SHOWN, now)).toBe(now)
})
