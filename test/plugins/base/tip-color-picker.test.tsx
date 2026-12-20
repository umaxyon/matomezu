// Tip と ColorPicker（base）の使い方: Tip は乗せると吹き出しを body（ダイアログの中ならそのダイアログ）に出し、出した側（既定は下、above で上）を data-side に持つ。入れ子では乗せた方だけを出す。
// ColorPicker は none を渡したときだけ「なし」を選べ、渡さなければ「なし」を出さず、値が無いときは見本の最初の色を見せる
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ColorPicker, NO_COLOR } from "../../../web/src/plugins/base/dialog-host/ColorPicker"
import { Tip } from "../../../web/src/plugins/base/utils/Tip"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

// ポップアップの文言（None）を引くので、画面の文脈の中に置く
const inContext = (children: React.ReactNode) => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "en",
  })
  return render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>,
  )
}

const palette = [
  { name: "primary", hex: "#3b82f6", label: "Primary" },
  { name: "danger", hex: "#ef4444", label: "Danger" },
]

// 出ている吹き出し（Tip が body かダイアログに描く物）
const bubbles = () => [...document.querySelectorAll("[data-side][data-align]")]
// Tip の押す物を包む箱を、窓の真ん中あたりにあると測らせる（上にも下にも入る）
const atMiddle = (el: Element) => {
  Object.defineProperty(el, "getBoundingClientRect", {
    value: () => ({ left: 100, top: 300, right: 120, bottom: 320, x: 100, y: 300, width: 20, height: 20 }),
  })
}

test("Tip は乗せると吹き出しを body に出し、出した側を data-side に持つ（既定は下）。離すと消える", () => {
  render(
    <>
      <Tip text="下">
        <button type="button">a</button>
      </Tip>
      <Tip text="上" side="above">
        <button type="button">b</button>
      </Tip>
    </>,
  )
  expect(bubbles()).toHaveLength(0)
  for (const name of ["a", "b"]) {
    const box = screen.getByRole("button", { name }).parentElement
    if (!box) throw new Error("no tip")
    atMiddle(box)
    fireEvent.pointerEnter(box)
  }
  expect(bubbles().map(b => [b.parentElement === document.body, b.textContent, b.getAttribute("data-side")])).toEqual([
    [true, "下", "below"],
    [true, "上", "above"],
  ])
  fireEvent.pointerLeave(screen.getByRole("button", { name: "a" }))
  expect(bubbles().map(b => b.textContent)).toEqual(["上"])
})

test("入れ子の Tip は、中に乗せると外の吹き出しを隠し、外へ戻ると外が出直す。外に乗せただけでは中は出ない", () => {
  render(
    <Tip text="外">
      <span>
        <Tip text="中">
          <button type="button">in</button>
        </Tip>
      </span>
    </Tip>,
  )
  const inner = screen.getByRole("button", { name: "in" })
  const outer = inner.parentElement?.parentElement?.parentElement
  if (!outer) throw new Error("no tip")
  fireEvent.pointerEnter(outer)
  expect(bubbles().map(b => b.textContent)).toEqual(["外"])
  fireEvent.pointerEnter(inner)
  expect(bubbles().map(b => b.textContent)).toEqual(["中"])
  // 中から外の箱へ出る（離れた先を外の箱にする。先が無いと窓から出たことになる）
  fireEvent.pointerOut(inner, { relatedTarget: inner.parentElement?.parentElement })
  expect(bubbles().map(b => b.textContent)).toEqual(["外"])
})

test("ダイアログの中の Tip は、吹き出しをそのダイアログに描く", () => {
  render(
    <dialog open>
      <Tip text="題">
        <button type="button">a</button>
      </Tip>
    </dialog>,
  )
  fireEvent.pointerEnter(screen.getByRole("button", { name: "a" }))
  expect(bubbles().map(b => b.parentElement?.tagName)).toEqual(["DIALOG"])
})

test("ColorPicker は none を渡したときだけ「なし」を出し、押すと NO_COLOR を渡す", () => {
  const picked: (string | typeof NO_COLOR)[] = []
  inContext(<ColorPicker label="色" value="primary" palette={palette} none="#cccccc" onChange={v => picked.push(v)} />)
  fireEvent.click(screen.getByRole("button", { name: "色" }))
  fireEvent.click(screen.getByRole("button", { name: "None" }))
  expect(picked).toEqual([NO_COLOR])
})

test("ColorPicker は none を渡さなければ「なし」を出さず、値が無いときのボタンは見本の最初の色になる", () => {
  inContext(<ColorPicker label="色" value={NO_COLOR} palette={palette} onChange={() => {}} />)
  const button = screen.getByRole("button", { name: "色" })
  expect(button.style.getPropertyValue("--color")).toBe("#3b82f6")
  expect(button.dataset.none).toBe("false") // 「なし」を選べないので、テーマに任せている印（点線の縁）は付けない
  fireEvent.click(button)
  expect(screen.queryByRole("button", { name: "None" })).toBeNull()
  expect(screen.getAllByRole("button").length).toBeGreaterThan(2) // 見本は出ている
})

test("ColorPicker は swatchesOnly なら見本だけを出し（四角・スライダー・値のテキストFormは無い）、見本の色に CSS の変数を使える", () => {
  const picked: (string | typeof NO_COLOR)[] = []
  const vars = [
    { name: "primary", hex: "var(--skin-palette-primary)", label: "Primary" },
    { name: "danger", hex: "var(--skin-palette-danger)", label: "Danger" },
  ]
  inContext(<ColorPicker label="色" value="primary" palette={vars} swatchesOnly onChange={v => picked.push(v)} />)
  const button = screen.getByRole("button", { name: "色" })
  expect(button.style.getPropertyValue("--color")).toBe("var(--skin-palette-primary)")
  fireEvent.click(button)
  expect(screen.queryByRole("slider")).toBeNull()
  expect(screen.queryByRole("textbox")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Danger" }))
  expect(picked).toEqual(["danger"])
})
