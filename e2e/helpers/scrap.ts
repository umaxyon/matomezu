// スクラップトレイ（書庫のシステムフォルダ）を扱う物: 切り抜く・フッタのボタンで開く・サムネイル・プレビューから運んで置く
import { expect, type Page } from "@playwright/test"
import { stillBox } from "./motion"
import { onPaper } from "./paper"

// 書庫の画面に出したスクラップトレイのサムネイル
export const thumbs = (page: Page) => page.locator("[data-scrap-thumb]")

// 書庫の画面の左のツリー（書庫の画面が出ているか）
export const libraryTree = (page: Page) => page.getByRole("navigation", { name: "フォルダ" })

// 紙の (x, y) を右クリックして、範囲はページ全体のまま切り抜く。切り抜くと、書庫がスクラップトレイで開く
export async function cutWholePage(page: Page, x = 700, y = 500) {
  const empty = await onPaper(page, x, y)
  await page.mouse.click(empty.x, empty.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "スクラップを切り抜く" }).click()
  const cut = page.getByRole("dialog", { name: "スクラップを切り抜く" })
  await expect(cut.locator("[data-scrap-area]")).toBeVisible()
  await cut.getByRole("button", { name: "トレイに入れる" }).click()
  await expect(cut).toBeHidden()
  await trayShown(page)
}

// 書庫の画面がスクラップトレイを出して止まるまで待つ
async function trayShown(page: Page) {
  await expect(page.getByRole("list", { name: "スクラップトレイ" })).toBeVisible()
  await stillBox(libraryTree(page).first())
}

// フッタメニューを開き、ツールボックスの並びの「スクラップトレイを開く」を押す
export async function openScrapTray(page: Page) {
  const tabs = (await page.locator("[data-page-tabs]").first().boundingBox())!
  await page.mouse.move(tabs.x + tabs.width - 20, tabs.y + tabs.height / 2)
  await page.getByRole("button", { name: "スクラップトレイを開く" }).click()
  await trayShown(page)
}

// 開いているプレビューのダイアログ（置ける形なら［スクリーンに戻る］がある）
export const previewDialog = (page: Page) => page.getByRole("dialog")

// プレビューの絵を掴み、画面の (x, y) へ運んで離す（掴むとダイアログが消える）
export async function carryTo(page: Page, to: { x: number; y: number }) {
  const pic = (await previewDialog(page).locator("[data-scrap-preview-picture]").boundingBox())!
  await page.mouse.move(pic.x + pic.width / 2, pic.y + pic.height / 2)
  await page.mouse.down()
  await expect(previewDialog(page)).toBeHidden()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
}
