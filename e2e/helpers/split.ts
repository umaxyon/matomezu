// 画面を分割する e2e の補助: 「画面を分割」で左右に分けると、窓の下半分に書庫のスクリーンが出る。そこでブックを選ぶと右のステージに開き、書庫のスクリーンは引っ込む
import { expect, type Page } from "@playwright/test"
import { stillBox } from "./motion"
import { pickFromMenu } from "./stage-menu"

// 書庫のスクリーンの、中身の一覧のうち見えている物（コントロールセンターの書庫の画面は隠れている）。滑り出る間の物も数える
const shownLibraries = (page: Page) => page.getByRole("list", { name: /の中身$/ }).locator("visible=true")

// 下に出た書庫のスクリーンの、中身の一覧。滑り込むスクリーンの後ろに退く物は、滑り込む間 inert で残るので除く
export const lowerLibrary = (page: Page) => shownLibraries(page).and(page.locator(":not([inert] *)"))

// 下に出た書庫のスクリーンが滑り込みきって止まってから、名前 title のブックを 2 回押す
// （滑り込む途中の行を dblclick すると、Playwright は 1 回目の押しの当たる物だけを確かめるので、2 回目が動いた先の別の行に当たる）
async function openInLower(page: Page, title: string) {
  await stillBox(lowerLibrary(page).first())
  await lowerLibrary(page).getByRole("button", { name: title, exact: true }).dblclick()
}

// i 番目のステージで「画面を分割」し、下に出た書庫のスクリーンで名前 title のブックを 2 回押して右のステージに開く
export async function splitWith(page: Page, title: string, i = 0) {
  await pickFromMenu(page, "画面を分割", i)
  await openInLower(page, title)
  await expect(shownLibraries(page)).toHaveCount(0)
}

// i 番目のステージの紙の右クリックのメニューのいちばん下の「書庫を開く」を押す（下の段に書庫のスクリーンが出る）
export async function openLibraryRow(page: Page, i = 0) {
  const stage = page.getByRole("region", { name: "ステージ" }).nth(i)
  const paper = stage.getByRole("img", { name: "紙" })
  await stillBox(paper)
  await paper.click({ button: "right", position: { x: 4, y: 4 }, force: true })
  await page.getByRole("menuitem", { name: "書庫を開く" }).click()
}

// i 番目のステージで「書庫を開く」し、下に出た書庫のスクリーンで名前 title のブックを 2 回押して、そのステージのブックを替える
export async function openWith(page: Page, title: string, i = 0) {
  await openLibraryRow(page, i)
  await openInLower(page, title)
  await expect(shownLibraries(page)).toHaveCount(0)
}
