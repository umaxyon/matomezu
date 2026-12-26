// 見たまま編集の入力Form（base の RichInput）の disabled: 書けない間は、装飾・貼り付け・補助から挿す・元に戻すのどれも本文を変えない。書けるなら変える
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { createRef } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { RichInput, type RichInputHandle } from "../../../web/src/plugins/base/text/RichInput"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })

// 書いて履歴を 1 つ積んでから disabled を渡し、頭の 1 字を選んで change をする。そのあとに渡された本文の並びを返す
function changesOf(disabled: boolean, change: (input: HTMLElement, handle: RichInputHandle) => void): string[] {
  cleanup()
  const seen: string[] = []
  const ref = createRef<RichInputHandle>()
  const view = (off: boolean, value: string) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <RichInput ref={ref} marks="rich" multiline label="x" value={value} onChange={v => seen.push(v)} disabled={off} />
    </MatomezuProvider>
  )
  const { rerender } = render(view(false, "あい"))
  const input = document.querySelector('[aria-label="x"]') as HTMLElement
  const selectFirst = () => {
    act(() => input.focus())
    const range = document.createRange()
    const text = document.createTreeWalker(input, NodeFilter.SHOW_TEXT).nextNode() as Text
    range.setStart(text, 0)
    range.setEnd(text, 1)
    document.getSelection()?.removeAllRanges()
    document.getSelection()?.addRange(range)
  }
  selectFirst()
  fireEvent.paste(input, { clipboardData: { getData: () => "う" } })
  expect(seen).toEqual(["うい"])
  rerender(view(disabled, "うい"))
  selectFirst()
  seen.length = 0
  act(() => change(input, ref.current as RichInputHandle))
  return seen
}

const ways: Record<string, (input: HTMLElement, handle: RichInputHandle) => void> = {
  装飾: (_, handle) => handle.decorate({ bold: true }),
  貼り付け: input => fireEvent.paste(input, { clipboardData: { getData: () => "え" } }),
  補助から挿す: (_, handle) => handle.textTarget?.insert("え"),
  元に戻す: input => fireEvent.keyDown(input, { key: "z", ctrlKey: true }),
}

for (const [name, change] of Object.entries(ways))
  test(`${name}は、書けない間は本文を変えず、書けるなら変える`, () => {
    expect(changesOf(false, change)).toHaveLength(1)
    expect(changesOf(true, change)).toEqual([])
  })
