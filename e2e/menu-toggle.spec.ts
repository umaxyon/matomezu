// 押すたびに開け閉めするメニューのボタン（書庫の「ページ新規作成」・ページタブの＋）: 開いている間にもう一度押すと閉じるだけで、
// そのあとの押しとキーボードでは、また開く
import { expect, type Locator, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { openFirstBook } from "./helpers/url"

async function expectToggles(page: Page, button: Locator) {
  const menu = page.getByRole("menu")
  await button.click()
  await expect(menu).toBeVisible()
  await button.click()
  await expect(menu).toHaveCount(0)

  // 閉じたあとは、押しでもキーボードでも開く
  await button.click()
  await expect(menu).toBeVisible()
  await button.click()
  await expect(menu).toHaveCount(0)
  await button.press("Enter")
  await expect(menu).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)

  // 開いている間にボタンを押し始めて、外で離したあとも、キーボードで開く
  await button.click()
  await expect(menu).toBeVisible()
  await button.hover()
  await page.mouse.down()
  await expect(menu).toHaveCount(0)
  await page.mouse.move(1, 1)
  await page.mouse.up()
  await expect(menu).toHaveCount(0)
  await button.press("Enter")
  await expect(menu).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
}

test("書庫の「ページ新規作成」は、開いている間にもう一度押すと閉じる", async ({ page }) => {
  await page.goto("/")
  await openLibraryScreen(page)
  await expectToggles(page, page.getByRole("button", { name: "ページ新規作成" }))
})

test("ページタブの＋は、開いている間にもう一度押すと閉じる", async ({ page }) => {
  await openFirstBook(page)
  await expectToggles(page, page.getByRole("button", { name: "ページを足す" }).first())
})
