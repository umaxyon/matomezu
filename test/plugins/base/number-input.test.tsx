// 数の入力Form（base の NumberInput）: 受ける字は打つたびに知らせ、外へ出たら数か NOT_A_NUMBER を知らせる。受けない字は value に戻す。
// enterLeaves なら Enter で外へ出る（変換中の Enter では出ない）
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render as renderBare } from "@testing-library/react"
import type { ReactElement } from "react"
import { NOT_A_NUMBER, NumberInput } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const render = (field: ReactElement) =>
  renderBare(field, {
    wrapper: ({ children }) => (
      <MatomezuProvider instance={createMatomezu({ plugins: BUILTIN_UI, lang: "ja" })} layout={DEFAULT_LAYOUT}>
        {children}
      </MatomezuProvider>
    ),
  })
const input = (c: HTMLElement) => c.querySelector("input")!

test("受ける字は打つたびに onTyped で知らせ、外へ出たら onLeave にその数が来て字はその数の字になる", () => {
  const typed: number[] = []
  const left: (number | typeof NOT_A_NUMBER)[] = []
  const view = render(
    <NumberInput value={10} accepts={n => n >= 6} onTyped={n => typed.push(n)} onLeave={n => left.push(n)} />,
  )
  const el = input(view.container)
  fireEvent.change(el, { target: { value: "3" } })
  fireEvent.change(el, { target: { value: "12.0" } })
  expect(typed).toEqual([12])
  fireEvent.blur(el)
  expect(left).toEqual([12])
  expect(el.value).toBe("12")
})

test("受けない字で外へ出たら onLeave に NOT_A_NUMBER が来て、字は value を shown で書いた物に戻る", () => {
  const left: (number | typeof NOT_A_NUMBER)[] = []
  const view = render(<NumberInput value={1.234} shown={n => n.toFixed(1)} onLeave={n => left.push(n)} />)
  const el = input(view.container)
  expect(el.value).toBe("1.2")
  fireEvent.change(el, { target: { value: "" } })
  fireEvent.blur(el)
  expect(left).toEqual([NOT_A_NUMBER])
  expect(el.value).toBe("1.2")
})

test("enterLeaves なら Enter で外へ出る。変換中の Enter と、enterLeaves の無いときは出ない", () => {
  const left: (number | typeof NOT_A_NUMBER)[] = []
  const leaves = render(<NumberInput value={1} enterLeaves onLeave={n => left.push(n)} />)
  const el = input(leaves.container)
  el.focus()
  fireEvent.keyDown(el, { key: "Enter", isComposing: true })
  expect(document.activeElement).toBe(el)
  fireEvent.keyDown(el, { key: "Enter" })
  expect(document.activeElement).not.toBe(el)
  cleanup()
  const stays = render(<NumberInput value={1} />)
  const other = input(stays.container)
  other.focus()
  fireEvent.keyDown(other, { key: "Enter" })
  expect(document.activeElement).toBe(other)
})
