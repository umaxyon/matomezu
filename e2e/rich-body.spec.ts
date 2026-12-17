// 文の装飾（base の RichBar・RichInput・RichText）: 箱のブロックを書く入力Form は装飾を見たまま書き、ブロックのバーで選んだ範囲を太字・文字の色にし、箱に装飾して描く
import { expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { TO_LINE_END } from "./helpers/keys"
import { addBox, items, onPaper } from "./helpers/paper"
import { selectText } from "./helpers/rich"
import { backToBook, openGeneral, settingsDialog } from "./helpers/settings"
import { openFirstBook } from "./helpers/url"

// 箱を置き、そのブロックをダブルクリックして、字を消して書き始める（書く入力Formとブロックのバーを返す）
async function placeAndWrite(page: Page) {
  await openFirstBook(page)
  await addBox(page, 200, 150, "x")
  await items(page).locator("[data-block]").dblclick()
  const writer = page.getByLabel("ブロックを書く")
  await expect(writer).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Delete")
  return { writer, bar: page.getByRole("toolbar", { name: "ブロックを変える" }) }
}

test("ブロックを書いている間、ブロックのバーで選んだ範囲を太字と注意の色にすると、記号は見せずに装飾して描き、書き終えた箱でも太字・色で描く", async ({
  page,
}) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("気をつける所")
  await selectText(writer, 0, 3)
  await bar.getByRole("button", { name: "太字" }).click()
  await expect(writer).toHaveText("気をつける所")
  await expect(writer.locator("[data-bold]")).toHaveText("気をつ")
  await bar.getByRole("button", { name: "注意" }).click()
  await expect(writer.locator('[data-bold][data-color="@matomezu/base:warn"]')).toHaveText("気をつ")
  await expect(writer.locator("[data-bold]")).toHaveCSS("color", "rgb(217, 119, 6)")
  await page.keyboard.press("Escape")
  await expect(writer).toBeHidden()
  const span = page.locator("[data-item] [data-line] span").first()
  await expect(span).toHaveText("気をつ")
  await expect(span).toHaveCSS("font-weight", "700")
  await expect(span).toHaveCSS("color", "rgb(217, 119, 6)")
  expect((await page.locator("[data-item] [data-line]").allTextContents()).join("")).toBe("気をつける所")
})

test("ブロックのバーのマーカーで選んだ範囲の下に帯を引き、書き終えた箱でも帯で描く。行の頭の「- 」「1. 」は、箱では点と番号にし、折り返した続きは字の頭にそろえる", async ({
  page,
}) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("大事な所")
  await selectText(writer, 0, 3)
  await bar.getByRole("button", { name: "マーカー" }).click()
  await expect(writer.locator("[data-marker]")).toHaveText("大事な")
  await page.keyboard.press(TO_LINE_END)
  await page.keyboard.press("Enter")
  await page.keyboard.type("- 目的を書く。長い文は折り返して、字の頭にそろう")
  await page.keyboard.press("Enter")
  await page.keyboard.type("2. 開く")
  await page.keyboard.press("Escape")
  await expect(writer).toBeHidden()
  const lines = page.locator("[data-item] [data-line]")
  await expect(lines.first().locator("span").first()).toHaveText("大事な")
  await expect(lines.first().locator("span").first()).toHaveCSS("background-image", /linear-gradient/)
  const texts = await lines.allTextContents()
  expect(texts[1]?.startsWith("• 目的")).toBe(true)
  expect(texts.at(-1)).toBe("2. 開く")
  // 折り返した続きの行は、点の幅だけ空けて字の頭をそろえる
  expect(texts.length).toBeGreaterThan(3)
  // 点の後ろの字（印の span の次の字）の左の端
  const textLeft = (i: number) =>
    lines.nth(i).evaluate(line => {
      const range = document.createRange()
      range.selectNode(line.childNodes[1] as Node)
      return range.getBoundingClientRect().x
    })
  expect(Math.abs((await textLeft(1)) - (await textLeft(2)))).toBeLessThan(1)
})

test("範囲を囲んだ色の中で色なしを押すと色が外れ、太字を押し直すと太字が外れる。範囲を選ばずに太字を押すと、次に書く字が太字", async ({
  page,
}) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("メモ")
  await selectText(writer, 0, 2)
  await bar.getByRole("button", { name: "情報" }).click()
  await expect(writer.locator("[data-color]")).toHaveText("メモ")
  await bar.getByRole("button", { name: "色なし" }).click()
  await expect(writer.locator("[data-color]")).toHaveCount(0)
  await bar.getByRole("button", { name: "太字" }).click()
  await expect(writer.locator("[data-bold]")).toHaveText("メモ")
  await bar.getByRole("button", { name: "太字" }).click()
  await expect(writer.locator("[data-bold]")).toHaveCount(0)
  await selectText(writer, 2, 2)
  await bar.getByRole("button", { name: "太字" }).click()
  await page.keyboard.type("帳")
  await expect(writer.locator("[data-bold]")).toHaveText("帳")
  await expect(writer).toHaveText("メモ帳")
})

test("記号の字を打てばそのまま字として残り、箱でも装飾にならない。書いている間の元に戻すは、書いた字を戻す", async ({
  page,
}) => {
  const { writer } = await placeAndWrite(page)
  await page.keyboard.type("y")
  await page.keyboard.press("ControlOrMeta+z")
  await expect(writer).toHaveText("")
  await page.keyboard.type("**a**{warn:b}")
  await expect(writer.locator("[data-bold], [data-color]")).toHaveCount(0)
  await page.keyboard.press("Escape")
  expect((await page.locator("[data-item] [data-line]").allTextContents()).join("")).toBe("**a**{warn:b}")
  await expect(page.locator("[data-item] [data-line] span")).toHaveCount(0)
})

test("行の編集で書いた本文は、確定の前からリストの行に重ねて見せ、キャンセルでは元に戻る", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "リスト")
  const at = await onPaper(page, 120, 120)
  await page.mouse.click(at.x, at.y)
  const add = page.getByRole("dialog", { name: "リストの追加" })
  await add.getByLabel("キャプション", { exact: true }).fill("予定")
  await add.getByRole("button", { name: "追加" }).click()
  const list = items(page).filter({ hasText: "予定" })
  await list.getByRole("button", { name: "行の追加" }).click()
  const row = page.getByRole("dialog", { name: "行の追加" })
  await row.getByLabel("キャプション", { exact: true }).fill("会議")
  await row.getByRole("button", { name: "追加" }).click()
  await list.getByRole("listitem").first().dblclick()
  const edit = page.getByRole("dialog", { name: "行の編集" })
  const body = edit.getByLabel("本文", { exact: true })
  await body.fill("中止")
  await selectText(body, 0, 2)
  // 装飾のボックスはキャプションの入力Form にもあるので、本文の入力Form と同じ枠の中の物を押す
  await body.locator("..").getByRole("toolbar", { name: "文字の装飾" }).getByRole("button", { name: "エラー" }).click()
  const span = list.getByRole("listitem").first().locator("span", { hasText: "中止" })
  await expect(span).toHaveCSS("color", "rgb(220, 38, 38)")
  await edit.getByRole("button", { name: "キャンセル" }).click()
  await expect(list.getByRole("listitem").first()).toHaveText("会議")
})

test("設定画面の「全体」で文字の色を自分用に変えると、図面の本文のその色が変わる", async ({ page }) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("注意")
  await selectText(writer, 0, 2)
  await bar.getByRole("button", { name: "注意" }).click()
  await page.keyboard.press("Escape")
  const span = page.locator("[data-item] [data-line] span").first()
  await expect(span).toHaveCSS("color", "rgb(217, 119, 6)")
  await (await openGeneral(page)).getByRole("button", { name: "注意" }).click()
  const picker = page.getByRole("dialog", { name: "色を選ぶ" })
  await picker.getByLabel("色の値（#rrggbb）").fill("#7c3aed")
  await picker.getByLabel("色の値（#rrggbb）").press("Enter")
  await page.keyboard.press("Escape")
  await settingsDialog(page).getByRole("button", { name: "閉じる" }).click()
  await backToBook(page)
  await expect(span).toHaveCSS("color", "rgb(124, 58, 237)")
})

test("箱を置いて書き始めたブロックは、書いている間にブロックのバーで太字と横の寄せを替えられ、押しても書き続ける", async ({
  page,
}) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "箱")
  const at = await onPaper(page, 200, 150)
  await page.mouse.click(at.x, at.y)
  const writer = page.getByLabel("ブロックを書く")
  await expect(writer).toBeFocused()
  await expect(page.getByRole("toolbar", { name: "ボックスを変える" })).toHaveCount(0)
  const bar = page.getByRole("toolbar", { name: "ブロックを変える" })
  await page.keyboard.type("真ん中")
  await selectText(writer, 0, 2)
  await bar.getByRole("button", { name: "太字" }).click()
  await expect(writer.locator("[data-bold]")).toHaveText("真ん")
  await page.keyboard.press(TO_LINE_END)
  await bar.getByRole("button", { name: "横の寄せ" }).click()
  await page.getByRole("menuitemradio", { name: "中央" }).click()
  await expect(writer).toBeFocused()
  await expect(items(page).locator("[data-block]")).toHaveAttribute("data-align", "center")
  await page.keyboard.type("に")
  await page.keyboard.press("Escape")
  await expect(writer).toBeHidden()
  const block = items(page).locator("[data-block]")
  await expect(block).toHaveText("真ん中に")
  await expect(block).toHaveAttribute("data-align", "center")
  await expect(block.locator("[data-line] span").first()).toHaveCSS("font-weight", "700")
})

test("ブロックのバーの 1 行を押すと、長い字は 1 行で … で切る。もう 1 度押すと折り返して全部見せる", async ({
  page,
}) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("長い字は箱の幅で折り返さずに一行で切って見せます")
  await bar.getByRole("button", { name: "1 行" }).click()
  await page.keyboard.press("Escape")
  await expect(writer).toBeHidden()
  const lines = items(page).locator("[data-block] [data-line]")
  await expect(lines).toHaveCount(1)
  await expect(lines.first()).toHaveText(/…$/)
  await page.getByRole("toolbar", { name: "ブロックを変える" }).getByRole("button", { name: "1 行" }).click()
  await expect(lines).not.toHaveCount(1)
  expect((await lines.allTextContents()).join("")).toBe("長い字は箱の幅で折り返さずに一行で切って見せます")
})

test("改行のあるブロックを 1 行にすると、書いている間は改行を ↵ の印で見せ、印のすぐ後ろに打て、Backspace で消せ、元に戻すで戻る。折り返すに戻すと元の行に戻る", async ({
  page,
}) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("上の行")
  await page.keyboard.press("Enter")
  const one = bar.getByRole("button", { name: "1 行" })
  await one.click()
  await expect(one).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.type("下")
  await expect(writer).toHaveText("上の行↵下")
  await expect(writer.locator("[data-newline]")).toHaveCount(1)
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Backspace")
  await expect(writer).toHaveText("上の行")
  await expect(writer.locator("[data-newline]")).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(writer.locator("[data-newline]")).toHaveCount(1)
  await page.keyboard.type("下の行")
  await expect(writer).toHaveText("上の行↵下の行")
  await page.keyboard.press("Enter")
  await expect(writer).toBeHidden()
  const lines = items(page).locator("[data-block] [data-line]")
  await expect(lines).toHaveCount(1)
  await page.getByRole("toolbar", { name: "ブロックを変える" }).getByRole("button", { name: "1 行" }).click()
  await expect(lines.first()).toHaveText("上の行")
  expect((await lines.allTextContents()).slice(1).join("")).toBe("下の行")
})

test("1 行のブロックで ↵ の印を含めて写すと改行として写り、貼ると印に戻る。切り取ると印ごと消える", async ({
  page,
}) => {
  const { writer, bar } = await placeAndWrite(page)
  await page.keyboard.type("上")
  await page.keyboard.press("Enter")
  await bar.getByRole("button", { name: "1 行" }).click()
  await page.keyboard.type("下")
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("ControlOrMeta+c")
  await page.keyboard.press(TO_LINE_END)
  await page.keyboard.press("ControlOrMeta+v")
  await expect(writer).toHaveText("上↵下上↵下")
  await expect(writer.locator("[data-newline]")).toHaveCount(2)
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("ControlOrMeta+x")
  await expect(writer).toHaveText("")
  await page.keyboard.press("ControlOrMeta+v")
  await expect(writer.locator("[data-newline]")).toHaveCount(2)
})
