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

test("ヘルプセンターは狭い窓で1列になり、マニュアルを開くと書庫に移る", async ({ page }) => {
  await page.goto("/")
  const name = "matomezu ヘルプセンター"
  await page.getByRole("button", { name }).click()
  const dialog = page.getByRole("dialog", { name })
  const rows = dialog.getByRole("listitem")
  await expect(rows.nth(0)).toContainText("モデル試験")
  await expect(rows.nth(1)).toContainText("マニュアル")
  const icon = rows.nth(1).locator("svg")
  await expect(icon).toBeVisible()
  const drawing = await icon.innerHTML()
  const sameLine = () =>
    rows.evaluateAll(items => items[0]?.getBoundingClientRect().top === items[1]?.getBoundingClientRect().top)
  await expect.poll(sameLine).toBe(true)
  await page.setViewportSize({ width: 375, height: 720 })
  await expect.poll(sameLine).toBe(false)
  for (const box of [dialog, dialog.getByRole("list")]) {
    expect(await box.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await rows.last().scrollIntoViewIfNeeded()
  await expect(rows.last()).toBeInViewport({ ratio: 1 })
  await rows.nth(1).getByRole("button", { name: "開く" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("list", { name: "マニュアル の中身" })).toBeVisible()
  await page.getByRole("button", { name: "‹ フォルダの木", exact: true }).click()
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const manuals = tree.getByRole("button", { name: "マニュアル", exact: true })
  await expect(manuals).toBeVisible()
  expect(await manuals.locator("svg").evaluateAll(icons => icons.map(icon => icon.innerHTML))).toContain(drawing)
})
