// キャプション（形・絵・リスト・リストの行・データ・線）とスライドの文字枠は、文字の装飾を読む（M-0420）: 描くときは太字と色を付け、
// 幅は記号を外した字で測り、探すときも記号を外す
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { captionTextWidth, plainText, TEXT_LOOK, textWidth } from "../../../web/src/plugins/base"
import { figureLayout } from "../../../web/src/plugins/base/art/size"
import { OneLineText } from "../../../web/src/plugins/base/text/OneLineText"
import { LINE } from "../../../web/src/plugins/items/line/line"
import { textFitSize } from "../../../web/src/plugins/items/slide/text-fit"

afterEach(cleanup)

test("1 行のキャプションは、marks が rich なら太字と色を付けて描き、none なら記号のまま描く", () => {
  const rich = render(<OneLineText marks="rich" text="**猫**と{warn:犬}" />)
  expect(rich.container.textContent).toBe("猫と犬")
  expect(rich.container.querySelector("span[style*='font-weight']")?.textContent).toBe("猫")
  cleanup()
  const plain = render(<OneLineText text="**猫**と" />)
  expect(plain.container.textContent).toBe("**猫**と")
})

test("キャプションの幅は、記号を外した字を太字の幅で測る", () => {
  expect(captionTextWidth("**会議**")).toBe(captionTextWidth("会議"))
  expect(captionTextWidth("会議")).toBe(Math.ceil(textWidth("会議", TEXT_LOOK.caption)))
})

test("絵のキャプションは、文字の装飾を読んで折り返す", () => {
  const { lines } = figureLayout({ figure: { w: 20, h: 20 }, wrap: 200, caption: "**猫**と犬", align: "center" })
  expect(lines.map(l => l.runs)).toEqual([
    [
      { text: "猫", bold: true, marker: false, color: null },
      { text: "と犬", bold: false, marker: false, color: null },
    ],
  ])
})

test("スライドの文字枠の幅は、記号を外し、太字は太字の幅で測る", () => {
  expect(textFitSize("**mmmm**", { fontSize: 24 }, null).w).toBeGreaterThan(
    textFitSize("mmmm", { fontSize: 24 }, null).w,
  )
  expect(textFitSize("**mmmm**", { fontSize: 24 }, null).w).toBeLessThan(
    textFitSize("\\*\\*mmmm\\*\\*", { fontSize: 24 }, null).w,
  )
})

test("線のキャプションは、文字の装飾を読む文字として探す", () => {
  const pieces = LINE.search?.piecesOf({ props: { caption: "**犬**へ" } } as never) ?? []
  expect(pieces).toEqual([{ piece: "caption", text: "**犬**へ", marks: "rich" }])
  expect(plainText(LINE.labelOf?.({ props: { caption: "**犬**へ" } } as never) ?? "", "rich")).toBe("犬へ")
})
