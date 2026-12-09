// 見たまま編集の入力Form（base の RichInput）の newlineMarks: 1 行の入力Formで、字の改行を ↵ の印で見せる。渡さない入力Formは印を出さない。貼り付けた改行は keepsPastedNewlines のときだけ残す
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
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
    inStore(<RichInput marks="rich" value={"上\n下\n"} onChange={() => {}} multiline={false} newlineMarks label="x" />),
  )
  expect(marks()).toHaveLength(2)
  expect(document.querySelector('[aria-label="x"] br')).toBeNull()
  rerender(inStore(<RichInput marks="rich" value={"上\n下\n"} onChange={() => {}} multiline={false} label="x" />))
  rerender(inStore(<RichInput marks="rich" value={"上\n下"} onChange={() => {}} multiline={false} label="x" />))
  expect(marks()).toHaveLength(0)
})

test("1 行の入力Formに貼り付けた改行は、keepsPastedNewlines なら印にして残し、渡さなければ newlineMarks でも空白にする", () => {
  const pasted: string[] = []
  const paste = (keeps: boolean) => {
    cleanup()
    render(
      inStore(
        <RichInput
          marks="rich"
          value=""
          onChange={t => pasted.push(t)}
          multiline={false}
          newlineMarks
          keepsPastedNewlines={keeps}
          label="x"
        />,
      ),
    )
    const input = document.querySelector('[aria-label="x"]') as HTMLElement
    input.focus()
    const at = document.createRange()
    at.setStart(input, 0)
    document.getSelection()?.removeAllRanges()
    document.getSelection()?.addRange(at)
    fireEvent.paste(input, { clipboardData: { getData: () => "上\n下" } })
  }
  paste(true)
  expect(marks()).toHaveLength(1)
  paste(false)
  expect(marks()).toHaveLength(0)
  expect(pasted).toEqual(["上\n下", "上 下"])
})
