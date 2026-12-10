// 模様（スライドの slide-pattern）: 選ぶとバーに今の模様のボタンが出て、押すと見本と名前の一覧が開き、押した模様に変わって閉じる。
// 機能台帳に無い模様は、ボタンに「知らない模様」と値の id を出す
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
  // 密度と起点の隅は、効く模様のときだけ
  await expect(page.getByRole("button", { name: "まばら" })).toBeVisible()
  await opener.click()
  await page.getByRole("menuitemradio", { name: "無地" }).click()
  await expect(page.getByRole("button", { name: "まばら" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "右下" })).toHaveCount(0)
  await items(page).nth(1).click()
  await expect(opener).toContainText("知らない模様 @ex/gone:pattern-x")
})
