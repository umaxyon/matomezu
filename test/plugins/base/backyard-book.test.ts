// バックヤードのブックを変える withBackyardBook: 変えられないときは、在るブックを読めない・作るブックの id がもう在る・作るブックが空・バックヤードが無い・edit が断った、のどれかを言う
import { expect, test } from "bun:test"
import type { Library } from "../../../web/src/core/folders"
import { idInText } from "../../../web/src/core/id-in-text"
import type { Book } from "../../../web/src/core/schema/book"
import { withBackyardBook } from "../../../web/src/plugins/base/library/backyard-book"
import { TICKETS_HISTORY } from "../../../web/src/plugins/base/library/backyards"
import { roomKey, YARD, yardWorld } from "../../backyard"
import { drawingPage } from "../../lineup"

const ctx = (id: string) => ({ newId: () => id })
// ページを 1 枚足す edit
const addPage = (book: Book) => ({ book: { ...book, lineup: [...book.lineup, drawingPage("new")] }, result: "added" })
const library = (): Library => {
  const { pages, folders } = yardWorld()
  return { pages, folders }
}

test("在るブックを変え、無ければ作ってバックヤードに置く", () => {
  const found = withBackyardBook(library(), TICKETS_HISTORY.id, roomKey("r1"), "r1", ctx("x"), addPage)
  expect("declined" in found ? found : [found.book, found.result]).toEqual(["b1", "added"])
  const made = withBackyardBook(library(), TICKETS_HISTORY.id, roomKey("r2"), "r2", ctx("b2"), addPage)
  expect("declined" in made ? made : [made.book, made.next.folders[YARD]?.lineup.map(r => r.id)]).toEqual([
    "b2",
    ["b1", "b2"],
  ])
})

test("変えられない訳を 1 つ言う", () => {
  const yard = TICKETS_HISTORY.id
  const { p1: _, ...pagesWithoutP1 } = library().pages
  const unread = { ...library(), pages: pagesWithoutP1 }
  expect(withBackyardBook(unread, yard, roomKey("r1"), "r1", ctx("x"), addPage)).toEqual({
    declined: `the book ${idInText("b1")} in the backyard ${yard} cannot be read`,
  })
  expect(withBackyardBook(library(), yard, roomKey("r2"), "r2", ctx("p1"), addPage)).toEqual({
    declined: `the new book's id ${idInText("p1")} is in the library already`,
  })
  expect(withBackyardBook(library(), yard, roomKey("r2"), "r2", ctx("b2"), book => ({ book, result: 0 }))).toEqual({
    declined: `nothing was written in the new book of the backyard ${yard}, and an empty book is not made`,
  })
  expect(withBackyardBook(library(), yard, roomKey("r1"), "r1", ctx("x"), () => ({ declined: "no" }))).toEqual({
    declined: "no",
  })
  const { [YARD]: __, ...foldersWithoutYard } = library().folders
  expect(
    withBackyardBook({ ...library(), folders: foldersWithoutYard }, yard, roomKey("r2"), "r2", ctx("b2"), addPage),
  ).toEqual({ declined: `there is no backyard ${yard} in the library` })
})
