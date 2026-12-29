// 押すたびに開け閉めするメニューのボタン（書庫の「ページ新規作成」・ページタブの＋）: 開いている間にもう一度押すと閉じるだけで、
// そのあとの押しとキーボードでは、また開く。分割した隣のステージの＋を押したときは、押した＋のメニューを開く
import { drawingPage, testBook } from "../test/lineup"
import { expect, type Locator, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [testBook("b1", "図面", [drawingPage("p1", { title: "ページ 1" }), drawingPage("p2", { title: "ページ 2" })])],
})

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

  // 右ボタンで押して閉じたあとも、キーボードで開く
  await button.click()
  await expect(menu).toBeVisible()
  await button.click({ button: "right" })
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

test("分割した隣のステージの＋を押すと、開いていたメニューが閉じて、押した＋のメニューが開く", async ({ page }) => {
  await openFirstBook(page)
  await page.getByRole("tab", { name: "ページ 2" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  const add = page.getByRole("button", { name: "ページを足す" })
  await expect(add).toHaveCount(2)
  const menu = page.getByRole("menu")
  await add.first().click()
  await expect(menu).toBeVisible()
  const left = (await menu.boundingBox())?.x ?? 0
  await add.last().click()
  await expect.poll(async () => (await menu.boundingBox())?.x ?? 0, { timeout: 5000 }).toBeGreaterThan(left)
})
