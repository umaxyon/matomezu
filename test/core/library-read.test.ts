// レコードが対象のアクションに渡す、読むだけの書庫（libraryRead）
import { expect, test } from "bun:test"
import { libraryRead } from "../../web/src/core/library-read"
import { library } from "../hidden-pages"

test("withContents は、書庫の全部のページメタと並びに、挙げた物の中身だけを足す。隠しページは、挙げた物の中に在っても渡さない", () => {
  const whole = library()
  const names = libraryRead(whole, "meta")
  const read = libraryRead(whole, { withContents: ["b1"] })
  expect(Object.keys(read.pages).sort()).toEqual(["p1", "p3", "x2"])
  expect(read.folders).toEqual(names.folders)
  expect(read.pages.p1).toEqual(whole.pages.p1!)
  expect(read.pages.p1).not.toEqual(names.pages.p1!)
  expect(read.pages.x2).toEqual(names.pages.x2!)
  expect(whole.pages.x2).not.toEqual(names.pages.x2!)
})

test("withContents に隠しページそのものを挙げても渡さない", () => {
  const whole = library()
  expect(libraryRead(whole, { withContents: ["x1"] })).toEqual(libraryRead(whole, "meta"))
})
