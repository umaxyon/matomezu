// フォローステップがバックヤードの中に行う事: make は workKey のブックが無ければ渡したブックを並びの末尾に置き、在れば何もしない（何度行っても同じ結果）。clear-annotations・purge はアノテーションを消す
import { expect, test } from "bun:test"
import { backyardIdOf, type Library } from "../../web/src/core/folders"
import { followedInBackyard } from "../../web/src/core/mediator"
import { drawingPage, testBook } from "../lineup"
import { libraryWith } from "../support"

const YARD = backyardIdOf("y")
const key = (id: string) => ({ subject: "s", id })
const NONE = () => []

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
  const done = followedInBackyard(library(), {}, [{ backyard: "y", key: key("b"), does: "make", book: made }], NONE)
  expect(done.ok && done.changes?.folders[YARD]).toMatchObject({
    lineup: [
      { id: "a", workKey: key("a") },
      { kind: "book", id: "b", workKey: key("b") },
    ],
  })
  expect(done.ok && done.changes?.folders.b).toMatchObject({ folderRole: "book", title: "B" })
  expect(done.ok && Object.keys(done.changes?.pages ?? {})).toEqual(["b-p"])
  const again = testBook("c", "C", [drawingPage("c-p")])
  expect(
    followedInBackyard(library(), {}, [{ backyard: "y", key: key("a"), does: "make", book: again }], NONE),
  ).toEqual({
    ok: true,
    annotations: {},
    bookAnnotations: {},
  })
})

test("make は、バックヤードの行が無いか、ブックの id がもう表に在れば何もしない", () => {
  const taken = testBook("a", "A", [drawingPage("x-p")])
  expect(
    followedInBackyard(library(), {}, [{ backyard: "y", key: key("b"), does: "make", book: taken }], NONE),
  ).toEqual({
    ok: true,
    annotations: {},
    bookAnnotations: {},
  })
  const made = testBook("b", "B", [drawingPage("b-p")])
  expect(followedInBackyard(library(), {}, [{ backyard: "z", key: key("b"), does: "make", book: made }], NONE)).toEqual(
    {
      ok: true,
      annotations: {},
      bookAnnotations: {},
    },
  )
})

test("clear-annotations と purge は、ブックのページのアノテーションと、ブックそれ自身のアノテーションを消す（無いブックは入れない）", () => {
  const note = { id: "n1", annotation: "note", anchors: ["a"], props: {} } as never
  const pageNote = { id: "n2", annotation: "note", anchors: ["x"], props: {} } as never
  const books = (id: string) => (id === "a" ? [note] : [])
  for (const does of ["clear-annotations", "purge"] as const) {
    const done = followedInBackyard(library(), { "a-p": [pageNote] }, [{ backyard: "y", key: key("a"), does }], books)
    expect(done.ok && done.annotations).toEqual({ "a-p": [] })
    expect(done.ok && done.bookAnnotations).toEqual({ a: [] })
  }
  const none = followedInBackyard(library(), {}, [{ backyard: "y", key: key("a"), does: "clear-annotations" }], NONE)
  expect(none.ok && none.bookAnnotations).toEqual({})
})
