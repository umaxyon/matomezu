// お気に入り: 書庫の行の右クリックで入れると、お気に入りのフォルダの一覧に出る。行を押すとツリーでその物へ移り、2 回押すと元のブックを開く。★ で外す
import { expect, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { stillBox } from "./helpers/motion"

const library = (page: Page) => page.getByRole("list", { name: "書庫 の中身" })
const favorites = (page: Page) => page.getByRole("list", { name: "お気に入り", exact: true })
const stageNames = (page: Page) => page.locator('[data-book-name] button[aria-haspopup="menu"]').locator("visible=true")

// ブックを開いたあと、ブックの置き場所から書庫の画面を開き、お気に入りのフォルダを開く
async function openFavorites(page: Page) {
  await page.getByRole("button", { name: "置き場所: 書庫" }).click()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }).first())
  await page
    .getByRole("navigation", { name: "フォルダ" })
    .first()
    .getByRole("button", { name: "お気に入り", exact: true })
    .click()
  await expect(favorites(page)).toBeVisible()
}

test("書庫の行の右クリックで「お気に入りに入れる」と、お気に入りのフォルダの一覧に出て、2 回押す・Enter で元のブックを開く。★ を押すと外れる", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await library(page).getByRole("button", { name: "残課題" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "お気に入りに入れる" }).click()
  await page
    .getByRole("navigation", { name: "フォルダ" })
    .first()
    .getByRole("button", { name: "お気に入り", exact: true })
    .click()
  // 行を押すと選び、2 回押すと元のブックを開く
  await favorites(page)
    .getByRole("button", { name: /残課題/ })
    .dblclick()
  await expect(favorites(page)).toHaveCount(0)
  await expect(stageNames(page)).toHaveText([/残課題/])
  // 1 回押すとフォルダの木でその物へ移り、一覧は出したまま。Enter で開く
  await openFavorites(page)
  await favorites(page)
    .getByRole("button", { name: /残課題/ })
    .click()
  await expect(favorites(page)).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(favorites(page)).toHaveCount(0)
  await expect(stageNames(page)).toHaveText([/残課題/])
  // ★ で外すと、一覧から消える
  await openFavorites(page)
  await favorites(page).getByRole("button", { name: "お気に入りから外す" }).click()
  await expect(favorites(page).getByRole("listitem")).toHaveCount(0)
})
