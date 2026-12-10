// お気に入り: 書庫の行の右クリックで入れると、お気に入りのフォルダに行が出て、その行を 2 回押すと元のブックを開く
import { expect, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"

const library = (page: Page) => page.getByRole("list", { name: "書庫 の中身" })
const stageNames = (page: Page) => page.locator('[data-book-name] button[aria-haspopup="menu"]').locator("visible=true")

test("書庫の行の右クリックで「お気に入りに入れる」と、お気に入りのフォルダに出て、2 回押すと元のブックを開く", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await library(page).getByRole("button", { name: "残課題" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "お気に入りに入れる" }).click()
  await library(page).getByRole("button", { name: "お気に入り", exact: true }).dblclick()
  const favorites = page.getByRole("list", { name: "お気に入り の中身" })
  await favorites.getByRole("button", { name: "残課題" }).dblclick()
  await expect(favorites).toHaveCount(0)
  await expect(stageNames(page)).toHaveText([/残課題/])
})
