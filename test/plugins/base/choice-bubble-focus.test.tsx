// 吹き出し（ChoiceBubble）は、開いたときだけ焦点を最初の物に移す。置いた側が描き直して onClose が別の関数になっても、焦点を動かさない
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ChoiceBubble } from "../../../web/src/plugins/base/utils/ChoiceBubble"

afterEach(cleanup)

const choices = ["一", "二"].map(label => ({ label, onPick: () => {} }))

test("置いた側が描き直しても、焦点は選んでいる物に残り、閉じるときは新しい onClose を呼ぶ", () => {
  const closes: string[] = []
  const bubble = (name: string) => (
    <ChoiceBubble at={{ x: 0, y: 0 }} choices={choices} onClose={() => closes.push(name)} />
  )
  const { rerender } = render(bubble("前"))
  expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "一" }))
  const second = screen.getByRole("menuitem", { name: "二" })
  second.focus()
  rerender(bubble("後"))
  expect(document.activeElement).toBe(second)
  fireEvent.pointerDown(document.body)
  expect(closes).toEqual(["後"])
})
