// 利用者が書庫から配布された案内を開く。
import { expect, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { storedBooks } from "./helpers/stored"

test.use({ books: [] })

test("マニュアルを開くと読み取り専用の Codex の記事が読める", async ({ page }) => {
  expect(await storedBooks(page.request)).toEqual([])
  await page.goto("/")
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await home.getByRole("button", { name: "マニュアル" }).dblclick()
  const folder = page.getByRole("list", { name: "マニュアル の中身" })
  await folder.getByRole("button", { name: "Codex の設定" }).dblclick()
  await expect(
    page.locator("[data-book-name]").filter({ hasText: "Codex の設定" }).getByText("読み取り専用"),
  ).toBeVisible()
  await expect(page.getByText('approvals_reviewer = "auto_review"', { exact: false }).first()).toBeVisible()
})

test("紹介スライドを開くと、日本語版と英語版のバインダがあり、同梱の画像が読める", async ({ page }) => {
  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "マニュアル" }).dblclick()
  await page
    .getByRole("list", { name: "マニュアル の中身" })
    .getByRole("button", { name: "matomezu紹介スライド" })
    .dblclick()
  await expect(page.locator("[data-book-name]").filter({ hasText: "matomezu紹介スライド" })).toBeVisible()
  await expect(page.getByText("紹介スライド（日本語）").first()).toBeVisible()
  await expect(page.getByText("Intro slides (English)").first()).toBeVisible()
  const cover = page.getByRole("region", { name: "ステージ" }).locator('img[src^="blob:"]').first()
  await expect.poll(() => cover.evaluate(i => (i as HTMLImageElement).naturalWidth)).toBe(1672)
})
