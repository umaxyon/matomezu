// 見たまま編集の入力Form（base の RichInput）の newlineMarks: 1 行の入力Formで、字の改行を ↵ の印で見せる。渡さない入力Formは印を出さない
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { RichInput } from "../../../web/src/plugins/base/text/RichInput"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })
const inStore = (node: ReactNode) => (
  <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
    {node}
  </MatomezuProvider>
)
const marks = () => document.querySelectorAll("[data-newline]")

test("newlineMarks の 1 行の入力Formは、字の改行を ↵ の印にし、終わりの改行にも br を置かない。渡さない 1 行の入力Formは印を出さない", () => {
  const { rerender } = render(
    inStore(<RichInput value={"上\n下\n"} onChange={() => {}} multiline={false} newlineMarks label="x" />),
  )
  expect(marks()).toHaveLength(2)
  expect(document.querySelector('[aria-label="x"] br')).toBeNull()
  rerender(inStore(<RichInput value={"上\n下\n"} onChange={() => {}} multiline={false} label="x" />))
  rerender(inStore(<RichInput value={"上\n下"} onChange={() => {}} multiline={false} label="x" />))
  expect(marks()).toHaveLength(0)
})
