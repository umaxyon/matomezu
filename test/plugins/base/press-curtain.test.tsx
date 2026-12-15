// 抜いた所だけを押せる幕（PressCurtain）: 抜いた所の外ではキーを動かさず、Tab は抜いた所と幕の物の中だけを回り、Escape は onEscape を呼ぶ。
// 抜いた所に付けたキーを外へ渡さない印は、幕が消えれば外す。押せなくする所の分け方（boxesAround）
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { boxesAround } from "../../../web/src/plugins/base/dialog-host/cutout-place"
import { PressCurtain } from "../../../web/src/plugins/base/dialog-host/PressCurtain"
import { CUTOUT_MARK } from "../../../web/src/plugins/base/utils/layer"

// 幕を通ったキーを受ける、画面のいちばん外
let passed: ((e: KeyboardEvent) => void) | undefined
afterEach(() => {
  cleanup()
  if (passed) window.removeEventListener("keydown", passed)
  passed = undefined
})

function shown() {
  const log: string[] = []
  passed = e => log.push(`key ${e.key}`)
  window.addEventListener("keydown", passed)
  const targets = () => [...document.querySelectorAll<HTMLElement>("[data-lit]")]
  const view = render(
    <div>
      <button type="button">外</button>
      <div data-lit>
        <input aria-label="頼み" />
        <button type="button">送る</button>
      </div>
      <PressCurtain
        label="練習"
        targets={targets}
        onEscape={() => log.push("escape")}
        panel={<button type="button">やめる</button>}
      >
        ここに書きます
      </PressCurtain>
    </div>,
  )
  for (const el of screen.getAllByRole("button").concat(screen.getByRole("textbox")))
    el.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as never
  return { log, view }
}

test("抜いた所の外のキーは止め、抜いた所の中のキーは通す。Escape はどこでも onEscape を呼び、変換中は呼ばない", () => {
  const { log } = shown()
  const input = screen.getByRole("textbox")
  expect(fireEvent.keyDown(screen.getByRole("button", { name: "外" }), { key: "a" })).toBe(false)
  expect(log).toEqual([])
  expect(fireEvent.keyDown(input, { key: "a" })).toBe(true)
  expect(log).toEqual(["key a"])
  fireEvent.keyDown(input, { key: "Escape", isComposing: true })
  expect(log).not.toContain("escape")
  fireEvent.keyDown(input, { key: "Escape" })
  fireEvent.keyDown(document.body, { key: "Escape" })
  expect(log.filter(l => l === "escape")).toHaveLength(2)
})

test("Tab は、抜いた所とパネルの中だけを回る", () => {
  shown()
  const tab = (shiftKey = false) => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey })
    return document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent
  }
  screen.getByRole("textbox").focus()
  expect([tab(), tab(), tab(), tab(true)]).toEqual(["送る", "やめる", "頼み", "やめる"])
})

test("抜いた物そのものの Enter は、押したのと同じになり、その物の Enter の働きは起きない。中の物の Enter はそのまま通す", () => {
  const { log } = shown()
  const lit = document.querySelector<HTMLElement>("[data-lit]") as HTMLElement
  lit.addEventListener("click", () => log.push("pressed"))
  expect(fireEvent.keyDown(lit, { key: "Enter" })).toBe(false)
  expect(log).toEqual(["pressed"])
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" })
  expect(log).toEqual(["pressed", "key Enter"])
})

test("幕とパネルには、押しても後ろのスタンドを閉じない印がある", () => {
  shown()
  expect(screen.getByRole("button", { name: "やめる" }).closest(`[${CUTOUT_MARK}]`)).not.toBeNull()
})

test("抜いた所には、キーを外の範囲へ渡さない印を付け、幕が消えれば外す", () => {
  const { view } = shown()
  const lit = document.querySelector("[data-lit]")
  expect(lit?.hasAttribute("data-key-stop")).toBe(true)
  view.rerender(<div data-lit />)
  expect(document.querySelectorAll("[data-key-stop]")).toHaveLength(0)
  expect(lit?.hasAttribute("data-key-stop")).toBe(false)
})

test("押せなくする所は、抜いた四角のどれにも重ならず、残りの全部を覆う（抜いた四角が重なっていても、窓の外へ出ていても）", () => {
  const view = { width: 100, height: 80 }
  const holes = [
    { left: 10, top: 10, width: 30, height: 20 },
    { left: 30, top: 20, width: 30, height: 20 },
    { left: 90, top: 70, width: 30, height: 30 },
  ]
  const within = (b: (typeof holes)[number], x: number, y: number) =>
    b.left < x && x < b.left + b.width && b.top < y && y < b.top + b.height
  const around = boxesAround(holes, view)
  for (let x = 0.5; x < view.width; x++)
    for (let y = 0.5; y < view.height; y++)
      expect(around.filter(b => within(b, x, y)).length).toBe(holes.some(h => within(h, x, y)) ? 0 : 1)
  expect(boxesAround([], view)).toEqual([{ left: 0, top: 0, ...view }])
})
