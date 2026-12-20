// ページだけを指すツアーのスポット: ステージに見えているページの所と、幕の上で回したホイールをページへ送る先
import { afterEach, expect, mock, test } from "bun:test"
import { pageBoxOn, wheelPageOn } from "../../../web/src/plugins/base/tour-run/whole-page"

afterEach(() => {
  document.body.innerHTML = ""
})

const placeAt = (el: Element, left: number, top: number, width: number, height: number) => {
  el.getBoundingClientRect = () =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect
}

// ステージ s1 と、paper なら紙の面（ステージより縦に長い）
function stageWith(paper: boolean): { view: HTMLElement; inner: HTMLElement } {
  const view = document.createElement("section")
  view.setAttribute("data-stage", "s1")
  placeAt(view, 0, 0, 1000, 600)
  const inner = document.createElement("div")
  if (paper) {
    inner.setAttribute("data-paper-surface", "")
    placeAt(inner, 200, 40, 600, 900)
  }
  view.append(inner)
  document.body.append(view)
  return { view, inner }
}

const wheel = (over: Partial<Parameters<typeof wheelPageOn>[1]> = {}) => ({
  clientX: 500,
  clientY: 300,
  deltaX: 0,
  deltaY: 120,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  ...over,
})

test("紙のあるページは、紙をステージの見えている所で切った所を、縁のとおりに抜く。紙の無いページはステージ", () => {
  stageWith(true)
  expect(pageBoxOn("s1")).toEqual({ left: 200, top: 40, width: 600, height: 560, snug: true })
  document.body.innerHTML = ""
  stageWith(false)
  expect(pageBoxOn("s1")).toMatchObject({ left: 0, top: 0, width: 1000, height: 600 })
  expect(pageBoxOn("none")).toBeNull()
})

test("紙のあるページの上で回したホイールは紙をずらし、拡大縮小のホイールとページの外で回した物は送らない", () => {
  stageWith(true)
  const pan = mock((_stage: string, _dx: number, _dy: number) => {})
  wheelPageOn("s1", wheel(), pan)
  expect(pan.mock.calls).toEqual([["s1", -0, -120]])
  wheelPageOn("s1", wheel({ ctrlKey: true }), pan)
  wheelPageOn("s1", wheel({ clientX: 100 }), pan)
  expect(pan.mock.calls.length).toBe(1)
})

test("紙の無いページの上で回したホイールは、その所でまだスクロールできる物をスクロールする", () => {
  const { inner } = stageWith(false)
  inner.style.overflowY = "auto"
  placeAt(inner, 0, 0, 1000, 600)
  Object.defineProperty(inner, "scrollHeight", { value: 2000 })
  Object.defineProperty(inner, "clientHeight", { value: 600 })
  const scrolled = mock((_to: ScrollToOptions) => {})
  inner.scrollBy = scrolled as unknown as typeof inner.scrollBy
  const pan = mock(() => {})
  wheelPageOn("s1", wheel(), pan)
  expect(scrolled.mock.calls).toEqual([[{ left: 0, top: 120 }]])
  expect(pan.mock.calls.length).toBe(0)
})
