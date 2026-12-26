// 星の段階評価（@matomezu/rating）: 図面の「形」のパネルから、ダイアログ無しで置く。星を押すとその星までの値になり（選んでいなくても）、同じ星でもう一度押すと 0。
// 選んでいる間は形の上にバー（色・刻み・値の数）が立ち、字は選んで Enter か形のダブルクリックでその場で書く（ダブルクリックでは値を変えない）。Ctrl か Shift を押しながらでは値を変えない
import { expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { items, paper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

async function placeRating(page: Page) {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await panel.getByRole("button", { name: "星の段階評価" }).click()
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 200, p.y + 150)
  const item = items(page).filter({ has: page.getByRole("img", { name: /^星 \d+ 個中/ }) })
  await expect(item).toHaveCount(1)
  await expect(item.getByRole("img", { name: /^星 5 個中/ })).toBeVisible()
  return item
}

// 左から n 番目（1 から）の星の真ん中を押す
async function pressStar(page: Page, stars: ReturnType<Page["getByRole"]>, n: number) {
  const b = (await stars.boundingBox())!
  const pitch = b.width / 5
  await page.mouse.click(b.x + pitch * (n - 1) + pitch * 0.4, b.y + b.height / 2)
}

test("星を押すとその星までの値になり、同じ星をもう一度押すと 0。0.5 刻みにすると星の左半分で半分", async ({ page }) => {
  const item = await placeRating(page)
  await page.keyboard.press("Escape")
  await page.mouse.click(10, 10) // 選びを外す
  const stars = item.getByRole("img", { name: /^星 5 個中/ })
  await pressStar(page, stars, 3)
  await expect(stars).toHaveAccessibleName("星 5 個中 3")
  await pressStar(page, stars, 3)
  await expect(stars).toHaveAccessibleName("星 5 個中 0")
  const bar = page.getByRole("toolbar", { name: "星の段階評価" })
  await bar.getByRole("button", { name: "刻み" }).click()
  await page.getByRole("menuitemradio", { name: "半分まで" }).click()
  const b = (await stars.boundingBox())!
  await page.mouse.click(b.x + (b.width / 5) * 1 + 2, b.y + b.height / 2) // 2 つ目の星の左の端
  await expect(stars).toHaveAccessibleName("星 5 個中 1.5")
})

test("選んで Enter で字をその場で書き、Enter で書くと星の下に出る。Escape は捨て、外を押すと書く", async ({ page }) => {
  const item = await placeRating(page)
  const stars = item.getByRole("img", { name: /^星 5 個中/ })
  const was = (await item.boundingBox())!.height
  await page.keyboard.press("Enter")
  const input = page.getByRole("textbox", { name: "字" })
  await expect(input).toBeVisible()
  await page.keyboard.type("使いやすさ")
  await page.keyboard.press("Enter")
  await expect(input).toBeHidden()
  await expect(item).toContainText("使いやすさ")
  await expect.poll(async () => (await item.boundingBox())!.height).toBeGreaterThan(was)
  // Escape は書いた字を捨てる
  await page.keyboard.press("Enter")
  await expect(input).toBeVisible()
  await page.keyboard.type("あいう")
  await page.keyboard.press("Escape")
  await expect(input).toBeHidden()
  await expect(item).toContainText("使いやすさ")
  await expect(item).not.toContainText("あいう")
  // ほかの所を押して焦点が外れると、書いた字が残る
  await page.keyboard.press("Enter")
  await page.keyboard.press("End")
  await page.keyboard.type("！")
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 600, p.y + 400)
  await expect(input).toBeHidden()
  await expect(item).toContainText("使いやすさ！")
  // 字は星の下
  const s = (await stars.boundingBox())!
  const text = (await item.getByText("使いやすさ").boundingBox())!
  expect(text.y).toBeGreaterThanOrEqual(s.y + s.height - 1)
})

test("枠の外の右のつまみを右へ引くと星が増え、左へ引くと減る（値は星の数に丸める）", async ({ page }) => {
  const item = await placeRating(page)
  const stars = item.getByRole("img", { name: /^星 \d+ 個中/ })
  await pressStar(page, stars, 4)
  await expect(stars).toHaveAccessibleName("星 5 個中 4")
  const grip = page.locator('[data-grip="max"]') // 項目の右に立つスタンドの中
  const drag = async (dx: number) => {
    const g = (await grip.boundingBox())!
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
    await page.mouse.down()
    await page.mouse.move(g.x + g.width / 2 + dx, g.y + g.height / 2, { steps: 5 })
    await page.mouse.up()
  }
  const pitch = (await stars.boundingBox())!.width / 5
  await drag(pitch * 2)
  await expect(stars).toHaveAccessibleName("星 7 個中 4")
  await drag(-pitch * 4)
  await expect(stars).toHaveAccessibleName("星 3 個中 3")
})

test("星をダブルクリックすると値は変えずに字を書き始め、Ctrl か Shift を押しながら星を押すと選ぶだけ", async ({
  page,
}) => {
  await page.clock.install() // 1 回目の押しのあとに値を書くまでの待ちを進める
  const item = await placeRating(page)
  await page.keyboard.press("Escape")
  await page.mouse.click(10, 10) // 選びを外す
  const stars = item.getByRole("img", { name: /^星 \d+ 個中/ })
  const b = (await stars.boundingBox())!
  await page.mouse.dblclick(b.x + (b.width / 5) * 2.4, b.y + b.height / 2)
  const input = item.getByRole("textbox", { name: "字" })
  await expect(input).toBeVisible()
  await page.clock.runFor(1000)
  await page.keyboard.type("見た目")
  await page.keyboard.press("Enter")
  await expect(item).toContainText("見た目")
  await expect(stars).toHaveAccessibleName("星 5 個中 0")
  for (const key of ["Control", "Shift"]) {
    await page.mouse.click(10, 10)
    await page.keyboard.down(key)
    await pressStar(page, stars, 4)
    await page.keyboard.up(key)
    await expect(page.getByRole("toolbar", { name: "星の段階評価" })).toBeVisible()
    await page.clock.runFor(1000)
    await expect(stars).toHaveAccessibleName("星 5 個中 0")
  }
  await pressStar(page, stars, 2)
  await expect(stars).toHaveAccessibleName("星 5 個中 2")
})

test("星の下の長い字は書いている間も書き終えたあとと同じ所で折り返す", async ({ page }) => {
  const item = await placeRating(page)
  const width = (await item.boundingBox())!.width
  await page.keyboard.press("Enter")
  const input = page.getByRole("textbox", { name: "字" })
  await expect(input).toBeFocused()
  const inputWidth = (await input.boundingBox())!.width
  const caption = "春の野原で見つけた花の色と形を夏の山で見つけた花と比べてみました"
  await page.keyboard.insertText(caption)
  await expect(input).toHaveText(caption)
  expect((await item.boundingBox())!.width).toBe(width)
  expect((await input.boundingBox())!.width).toBe(inputWidth)
  // 各文字の縦位置から、入力中に画面で分かれた行を読む
  const lines = await input.evaluate(el => {
    const rows = new Map<number, string>()
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const text = node.textContent ?? ""
      for (let i = 0; i < text.length; i++) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const y = range.getBoundingClientRect().y
        rows.set(y, (rows.get(y) ?? "") + text[i])
      }
    }
    return [...rows.values()]
  })
  expect(lines.length).toBeGreaterThan(1)
  expect(await input.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press("Enter")
  await expect(input).toBeHidden()
  for (const line of lines) await expect(item.getByText(line, { exact: true })).toBeVisible()
})
