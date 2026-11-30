// 画面を分割する e2e の補助: 「画面を分割」で左右に分けると、窓の下半分に書庫のスクリーンが出る。そこでブックを選ぶと右のステージに開き、書庫のスクリーンは引っ込む
import { expect, type Page } from "@playwright/test"
import { pickFromMenu } from "./stage-menu"

// 書庫のスクリーンの、右の枠の中身のうち見えている物（コントロールセンターの書庫の画面は隠れている）。滑り出る間の物も数える
const shownLibraries = (page: Page) => page.getByRole("list", { name: /の中身$/ }).locator("visible=true")

// 下に出た書庫のスクリーンの、右の枠の中身。滑り込むスクリーンの後ろに退く物は、滑り込む間 inert で残るので除く
export const lowerLibrary = (page: Page) => shownLibraries(page).and(page.locator(":not([inert] *)"))

// i 番目のステージで「画面を分割」し、下に出た書庫のスクリーンで名前 title のブックを 2 回押して右のステージに開く
export async function splitWith(page: Page, title: string, i = 0) {
  await pickFromMenu(page, "画面を分割", i)
  await lowerLibrary(page).getByRole("button", { name: title, exact: true }).dblclick()
  await expect(shownLibraries(page)).toHaveCount(0)
}

// i 番目のステージで「書庫を開く」し、下に出た書庫のスクリーンで名前 title のブックを 2 回押して、そのステージのブックを替える
export async function openWith(page: Page, title: string, i = 0) {
  await pickFromMenu(page, "書庫を開く", i)
  await lowerLibrary(page).getByRole("button", { name: title, exact: true }).dblclick()
  await expect(shownLibraries(page)).toHaveCount(0)
}
