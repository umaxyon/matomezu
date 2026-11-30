// 道具のアイコン（右ボタンの長押しか Space で開く）を押す e2e の補助
import type { Page } from "@playwright/test"

export const picker = (page: Page) => page.getByRole("toolbar", { name: "ツールの切り替え" })

// 開いている道具のアイコンの name を押す
export async function pickTool(page: Page, name: string) {
  await picker(page).getByRole("button", { name }).click()
}
