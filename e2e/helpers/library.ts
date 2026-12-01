// 書庫の画面を開く物
import type { Page } from "@playwright/test"
import { stillBox } from "./motion"

// 「書庫」のボタンで書庫の画面を開き、書庫の画面が降りきって止まるまで待つ。
// 降りてくる途中の行を dblclick すると、Playwright は 1 回目の押しの当たる物だけを確かめるので、2 回目が動いた先の別の物に当たる
export async function openLibraryScreen(page: Page) {
  await page.getByRole("button", { name: "書庫", exact: true }).first().click()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }).first())
}
