// 外を押すか Esc で閉じるフック（useCloseOnPressOutsideOrEscape）: 中と見る物はいくつでも渡せ、閉じている間と外したあとは何も受けず、変換中の Esc では閉じない
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useRef } from "react"
import { useCloseOnPressOutsideOrEscape } from "../../../web/src/plugins/base/utils/open-until-press-outside"

afterEach(cleanup)

function Box({ open, opener, onClose }: { open: boolean; opener: HTMLElement | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useCloseOnPressOutsideOrEscape(open, [ref, opener], onClose)
  return <div ref={ref}>box</div>
}

function setup() {
  const closes: string[] = []
  const opener = document.createElement("button")
  document.body.append(opener)
  const box = (open: boolean, name = "first") => <Box open={open} opener={opener} onClose={() => closes.push(name)} />
  const { rerender, unmount } = render(box(true))
  return { closes, opener, draw: (open: boolean, name?: string) => rerender(box(open, name)), unmount }
}

test("渡したどの物の中（ref でも要素でも）を押しても閉じず、外を押すと、いま渡している onClose で閉じる", () => {
  const { closes, opener, draw } = setup()
  try {
    fireEvent.pointerDown(screen.getByText("box"))
    fireEvent.pointerDown(opener)
    expect(closes).toEqual([])
    draw(true, "second")
    fireEvent.pointerDown(document.body)
    expect(closes).toEqual(["second"])
  } finally {
    opener.remove()
  }
})

test("Esc で閉じ、ブラウザの動きも止める。変換中の Esc とほかのキーは受けずに通す", () => {
  const { closes, opener } = setup()
  try {
    expect(fireEvent.keyDown(document.body, { key: "Escape", isComposing: true })).toBe(true)
    expect(fireEvent.keyDown(document.body, { key: "Escape", keyCode: 229 })).toBe(true)
    expect(fireEvent.keyDown(document.body, { key: "a" })).toBe(true)
    expect(closes).toEqual([])
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(false)
    expect(closes).toEqual(["first"])
  } finally {
    opener.remove()
  }
})

test("閉じている間と、外したあとは、押しも Esc も受けない", () => {
  const { closes, opener, draw, unmount } = setup()
  const both = () => {
    fireEvent.pointerDown(document.body)
    return fireEvent.keyDown(document.body, { key: "Escape" })
  }
  try {
    draw(false)
    expect(both()).toBe(true)
    draw(true)
    unmount()
    expect(both()).toBe(true)
    expect(closes).toEqual([])
  } finally {
    opener.remove()
  }
})
