// 物の右上の角にまとめた物の吹き出し（corner-status/corner.tsx）の閉じ方: 外を押すか Esc で閉じ、その Esc は窓のキーの受け口へ渡さない
import { afterEach, beforeEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { NO_STAGE } from "../../../web/src/core/stage"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { AtCorner, CornersProvider } from "../../../web/src/plugins/base/corner-status/corner"
import { FOLDED_NOTE_STATUS, READ_NOTE_STATUS } from "../../../web/src/plugins/base/note/ui"
import { AnchorsProvider, useAnchorRef } from "../../../web/src/plugins/base/stand/anchor-context"
import { StandLayer } from "../../../web/src/plugins/base/stand/anchors"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

// 大きさの無いテストの文書で、レイヤーは 800×600、ほかの物はその中ほどにあると測らせる
const measured = Element.prototype.getBoundingClientRect
const sizes = ["clientWidth", "clientHeight"] as const
const sized = sizes.map(name => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const)
const layerSize = (size: number) => ({
  configurable: true,
  get(this: HTMLElement) {
    return this.hasAttribute("data-stand-layer") ? size : 0
  },
})
beforeEach(() => {
  Object.defineProperties(HTMLElement.prototype, { clientWidth: layerSize(800), clientHeight: layerSize(600) })
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return this.hasAttribute("data-stand-layer") ? new DOMRect(0, 0, 800, 600) : new DOMRect(300, 300, 100, 40)
  }
})
afterEach(() => {
  cleanup()
  Element.prototype.getBoundingClientRect = measured
  for (const [name, was] of sized) {
    if (was) Object.defineProperty(HTMLElement.prototype, name, was)
    else Reflect.deleteProperty(HTMLElement.prototype, name)
  }
})

function Thing() {
  const anchorRef = useAnchorRef()
  return <div ref={anchorRef("a1")}>thing</div>
}

function setup() {
  const instance = createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER, lang: "en" })
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <AnchorsProvider place={{ stage: NO_STAGE, screen: "s1" }}>
        <CornersProvider>
          <Thing />
          <StandLayer />
          <AtCorner anchor="a1" status={FOLDED_NOTE_STATUS.id} at="1">
            <button type="button">first</button>
          </AtCorner>
          <AtCorner anchor="a1" status={READ_NOTE_STATUS.id} at="2">
            <button type="button">second</button>
          </AtCorner>
        </CornersProvider>
      </AnchorsProvider>
    </MatomezuProvider>,
  )
  const stack = screen.getByRole("button", { name: "Show the 2 things at the corner" })
  return { stack, opened: () => stack.getAttribute("aria-expanded") === "true" }
}

test("角の吹き出しは、中を押しても閉じず、外を押すと閉じる", () => {
  const { stack, opened } = setup()
  fireEvent.click(stack)
  expect(opened()).toBe(true)
  fireEvent.pointerDown(screen.getByRole("button", { name: "first" }))
  expect(opened()).toBe(true)
  fireEvent.pointerDown(document.body)
  expect(opened()).toBe(false)
})

test("角の吹き出しを閉じる Esc は窓のキーの受け口へ届かず、ブラウザの動きも止める。閉じたあとの Esc は届く", () => {
  const { stack, opened } = setup()
  const keys: string[] = []
  const heard = (e: KeyboardEvent) => keys.push(e.key)
  window.addEventListener("keydown", heard)
  try {
    fireEvent.click(stack)
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(false)
    expect(opened()).toBe(false)
    expect(keys).toEqual([])
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(keys).toEqual(["Escape"])
  } finally {
    window.removeEventListener("keydown", heard)
  }
})
