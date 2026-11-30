// クリックとダブルクリックを分けるフック: 1 回目を待つ間に押した物の外が押されるか、キーが押されたら、待っているクリックを捨てる（修飾キーだけと押し続けの繰り返しは捨てない）。押した物の中の 2 回目はダブルクリック
import { afterEach, beforeEach, expect, jest, test } from "bun:test"
import { renderHook } from "@testing-library/react"
import type { MouseEvent } from "react"
import { CLICK_WAIT_MS, useClickOrDouble } from "../../../web/src/plugins/base/utils/useClickOrDouble"

beforeEach(() => jest.useFakeTimers())
afterEach(() => {
  jest.useRealTimers()
  document.body.replaceChildren()
})

function setup() {
  const row = document.createElement("button")
  const inner = document.createElement("span")
  row.append(inner)
  const other = document.createElement("button")
  document.body.append(row, other)
  const clicks: number[] = []
  let doubles = 0
  const hook = renderHook(() =>
    useClickOrDouble(
      () => clicks.push(1),
      () => doubles++,
    ),
  )
  const press = (detail: number) =>
    hook.result.current({ detail, currentTarget: row, clientX: 1, clientY: 2 } as unknown as MouseEvent<HTMLElement>)
  const pointerDown = (el: Element) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
  const keyDown = (key: string, repeat = false) =>
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, repeat, bubbles: true }))
  return { row, inner, other, clicks, doubles: () => doubles, hook, press, pointerDown, keyDown }
}

test("待っている間に何も押されなければ、待ったあとにクリック", () => {
  const s = setup()
  s.press(1)
  jest.advanceTimersByTime(CLICK_WAIT_MS - 1)
  expect(s.clicks).toHaveLength(0)
  jest.advanceTimersByTime(1)
  expect(s.clicks).toHaveLength(1)
})

test("待っている間に押した物の外が押されたら、クリックを捨てる", () => {
  const s = setup()
  s.press(1)
  s.pointerDown(s.other)
  jest.advanceTimersByTime(CLICK_WAIT_MS)
  expect(s.clicks).toHaveLength(0)
  expect(s.doubles()).toBe(0)
})

test("待っている間にキーが押されたら、クリックを捨てる", () => {
  const s = setup()
  s.press(1)
  s.keyDown("Delete")
  jest.advanceTimersByTime(CLICK_WAIT_MS)
  expect(s.clicks).toHaveLength(0)
})

test("修飾キーだけと、押し続けの繰り返しでは捨てない", () => {
  const s = setup()
  s.press(1)
  s.keyDown("Shift")
  s.keyDown("Control")
  s.keyDown("a", true)
  jest.advanceTimersByTime(CLICK_WAIT_MS)
  expect(s.clicks).toHaveLength(1)
})

test("押した物の中の 2 回目はダブルクリックで、クリックは起こさない", () => {
  const s = setup()
  s.press(1)
  s.pointerDown(s.inner)
  s.press(2)
  jest.advanceTimersByTime(CLICK_WAIT_MS)
  expect(s.doubles()).toBe(1)
  expect(s.clicks).toHaveLength(0)
})

test("待ち終えたあと・ダブルクリックのあと・外したあとは、外を押しても何も起こさない（聞き手が残らない）", () => {
  const spy = jest.spyOn(document, "removeEventListener")
  const s = setup()
  s.press(1)
  jest.advanceTimersByTime(CLICK_WAIT_MS)
  s.press(1)
  s.press(2)
  s.press(1)
  s.hook.unmount()
  const removed = (type: string) => spy.mock.calls.filter(([t]) => t === type).length
  expect(removed("pointerdown")).toBe(3)
  expect(removed("keydown")).toBe(3)
  spy.mockRestore()
  s.pointerDown(s.other)
  s.keyDown("Delete")
  jest.advanceTimersByTime(CLICK_WAIT_MS)
  expect(s.clicks).toHaveLength(1)
  expect(s.doubles()).toBe(1)
})
