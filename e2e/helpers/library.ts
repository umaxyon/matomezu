// 書庫の画面を開く物
import { expect, type Page } from "@playwright/test"
import { stillBox } from "./motion"

// 「書庫」のボタンで書庫の画面を開き、書庫の画面が降りきって止まるまで待つ。
// 降りてくる途中の行を dblclick すると、Playwright は 1 回目の押しの当たる物だけを確かめるので、2 回目が動いた先の別の物に当たる
export async function openLibraryScreen(page: Page) {
  await page.getByRole("button", { name: "書庫", exact: true }).first().click()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }).first())
}

// 書庫の「ツリーで追う」（既定は入っている）を切る。追う間は、選んだ行・入ったフォルダの中もツリーに出るので、ツリーの開閉の印そのものを見る試しで使う
export async function stopFollowing(page: Page) {
  const follow = page.getByRole("button", { name: "ツリーで追う" })
  await follow.click()
  await expect(follow).toHaveAttribute("aria-pressed", "false")
}
