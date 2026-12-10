// 模様（スライドの slide-pattern）: 選ぶとバーに今の模様のボタンが出て、押すと見本と名前の一覧が開き、押した模様に変わって閉じる。
// 機能台帳に無い模様は、ボタンに「知らない模様」と値の id を出す。タイルの模様は図の上の間隔のつまみを、グラデーションは始まりと終わりのつまみを引いて変える
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, test } from "./fixtures"
import { items } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const PATTERN = "@matomezu/slide:slide-pattern"
test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
          { id: "p", item: PATTERN, x: 100, y: 300, w: 400, h: 250, props: {} },
          { id: "u", item: PATTERN, x: 700, y: 300, w: 300, h: 200, props: { pattern: "@ex/gone:pattern-x" } },
        ]),
      ),
    ]),
  ],
})

test("バーの模様のボタンで一覧を開き、押した模様に変わって閉じる。知らない模様はボタンに値の id を出す", async ({
  page,
}) => {
  await openFirstBook(page)
  await items(page).first().click()
  const opener = page.getByRole("button", { name: "模様", exact: true })
  await expect(opener).toContainText("点")
  await opener.click()
  await expect(page.getByRole("menuitemradio")).toHaveCount(13)
  await expect(page.getByRole("menuitemradio", { name: "点" })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("menuitemradio", { name: "青海波" }).click()
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(opener).toContainText("青海波")
  // 起点の隅は、効く模様のときだけ
  await expect(page.getByRole("button", { name: "右下" })).toBeVisible()
  await opener.click()
  await page.getByRole("menuitemradio", { name: "無地" }).click()
  await expect(page.getByRole("button", { name: "右下" })).toHaveCount(0)
  await items(page).nth(1).click()
  await expect(opener).toContainText("知らない模様 @ex/gone:pattern-x")
})

test("間隔のつまみを起点の隅へ寄せると模様が細かくなり、グラデーションは始まりのつまみを引くと向きが変わる", async ({
  page,
}) => {
  await openFirstBook(page)
  await items(page).first().click()
  const tile = page.locator("[data-item] pattern").first()
  const width = async () => Number(await tile.getAttribute("width"))
  // 点のタイル（16px）は、置いたときの間隔 ×1.6
  await expect.poll(width).toBeCloseTo(25.6, 1)
  await expect(page.locator("[data-point]")).toHaveCount(1)
  const handle = (await page.locator('[data-point="0"]').boundingBox())!
  const frame = (await items(page).first().boundingBox())!
  // 右下の隅へ寄せると、いちばん狭い間隔（×0.6）で止まる
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(frame.x + frame.width - 1, frame.y + frame.height - 1, { steps: 6 })
  await page.mouse.up()
  await expect.poll(width).toBeCloseTo(9.6, 1)

  // グラデーションに変えると、始まりと終わりの 2 つのつまみ
  const opener = page.getByRole("button", { name: "模様", exact: true })
  await opener.click()
  await page.getByRole("menuitemradio", { name: "グラデーション" }).click()
  await expect(page.locator("[data-point]")).toHaveCount(2)
  const gradient = page.locator("[data-item] linearGradient").first()
  await expect(gradient).toHaveAttribute("x1", "400")
  // 始まり（右下）を左下の隅の外まで引くと、枠の縁（左下の隅）で止まり、左から右へ透ける
  const start = (await page.locator('[data-point="0"]').boundingBox())!
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(frame.x - 30, frame.y + frame.height + 30, { steps: 6 })
  await page.mouse.up()
  await expect(gradient).toHaveAttribute("x1", "0")
  await expect(gradient).toHaveAttribute("y1", "250")
})
