// 右プレスメニュー（右ボタンの長押しか Space で開く）を押す e2e の補助
import { expect, type Page } from "@playwright/test"

export const picker = (page: Page) => page.getByRole("toolbar", { name: "右プレスメニュー" })

// 開いている右プレスメニューの name を押す
export async function pickTool(page: Page, name: string) {
  await picker(page).getByRole("button", { name }).click()
}

// 左下の道具の輪（押すと組の次の道具）。ブックスクリーンの後ろに隠れたスクリーン（コントロールセンターなど）の輪も DOM に在り、そちらが先に並ぶことがあるので、見えている物から選ぶ
const wheel = (page: Page) => page.locator("button[data-tool]").filter({ visible: true }).first()

// 今の道具の id
export const toolNow = (page: Page) => wheel(page).getAttribute("data-tool")

// 左下の輪を押して、道具を id にする（使えるようになるまで待つ。参加した AI が画面に届く前は鳥を飛ばすので）
export async function switchTool(page: Page, id: string) {
  await expect(async () => {
    if ((await toolNow(page)) !== id) await wheel(page).click()
    expect(await toolNow(page)).toBe(id)
  }).toPass()
}
