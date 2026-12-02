// 道具のアイコン（右ボタンの長押しか Space で開く）を押す e2e の補助
import { expect, type Page } from "@playwright/test"

export const picker = (page: Page) => page.getByRole("toolbar", { name: "ツールの切り替え" })

// 開いている道具のアイコンの name を押す
export async function pickTool(page: Page, name: string) {
  await picker(page).getByRole("button", { name }).click()
}

// 左下の道具の輪（押すと組の次の道具）
const wheel = (page: Page) => page.locator("button[data-tool]").first()

// 今の道具の id
export const toolNow = (page: Page) => wheel(page).getAttribute("data-tool")

// 左下の輪を押して、道具を id にする（使えるようになるまで待つ。参加した AI が画面に届く前は鳥を飛ばすので）
export async function switchTool(page: Page, id: string) {
  await expect(async () => {
    if ((await toolNow(page)) !== id) await wheel(page).click()
    expect(await toolNow(page)).toBe(id)
  }).toPass()
}
