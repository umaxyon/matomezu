// フォローステップがバックヤードの中に行う事の make: workKey のブックが無ければ渡したブックを並びの末尾に置き、在れば何もしない（何度行っても同じ結果）
import { expect, test } from "bun:test"
import { backyardIdOf, type Library } from "../../web/src/core/folders"
import { followedInBackyard } from "../../web/src/core/mediator"
import { drawingPage, testBook } from "../lineup"
import { libraryWith } from "../support"

const YARD = backyardIdOf("y")
const key = (id: string) => ({ subject: "s", id })

// バックヤード y に、workKey s/a のブック a（ページ a-p）が在る書庫
function library(): Library {
  const books = libraryWith([testBook("a", "a", [drawingPage("a-p")])])
  return {
    pages: books.pages,
    folders: {
      ...books.folders,
      [YARD]: {
        folderRole: "backyard",
        id: YARD,
        backyard: "y",
        lineup: [{ kind: "book", id: "a", workKey: key("a") }],
      },
    } as never,
  }
}

test("make は、ブックが無ければ渡したブックをバックヤードの末尾に置き、在れば変えない", () => {
  const made = testBook("b", "B", [drawingPage("b-p")])
  const done = followedInBackyard(library(), {}, [{ backyard: "y", key: key("b"), does: "make", book: made }])
  expect(done.ok && done.changes?.folders[YARD]).toMatchObject({
    lineup: [
      { id: "a", workKey: key("a") },
      { kind: "book", id: "b", workKey: key("b") },
    ],
  })
  expect(done.ok && done.changes?.folders.b).toMatchObject({ folderRole: "book", title: "B" })
  expect(done.ok && Object.keys(done.changes?.pages ?? {})).toEqual(["b-p"])
  const again = testBook("c", "C", [drawingPage("c-p")])
  expect(followedInBackyard(library(), {}, [{ backyard: "y", key: key("a"), does: "make", book: again }])).toEqual({
    ok: true,
    annotations: {},
  })
})

test("make は、バックヤードの行が無いか、ブックの id がもう表に在れば何もしない", () => {
  const taken = testBook("a", "A", [drawingPage("x-p")])
  expect(followedInBackyard(library(), {}, [{ backyard: "y", key: key("b"), does: "make", book: taken }])).toEqual({
    ok: true,
    annotations: {},
  })
  const made = testBook("b", "B", [drawingPage("b-p")])
  expect(followedInBackyard(library(), {}, [{ backyard: "z", key: key("b"), does: "make", book: made }])).toEqual({
    ok: true,
    annotations: {},
  })
})
