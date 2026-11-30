// ステージの下の行のブックの名前のボタンと、その上に上がるフッタメニュー
import { expect, type Locator, type Page } from "@playwright/test"
import { stillBox } from "./motion"

// ブックの名前のボタン trigger の、フッタメニュー
export const menuOf = (trigger: Locator) => trigger.locator("xpath=../following-sibling::div[1]")

// i 番目のステージの下の行のブックの名前のボタン
export const menuTrigger = (page: Page, i = 0) =>
  page.locator('button[aria-haspopup="menu"]:not([aria-label="ページを足す"])').nth(i)

// i 番目のステージの下の行のブックの名前のボタンにマウスを乗せ、上がったフッタメニューの中のボタン name を返す。
// ボタンが止まってから乗せ、メニューが上がるまで乗せ直す（ステージが伸びるなどで、下の行がマウスの下から外れるとメニューが下がる）
export async function fromMenu(page: Page, name: string, i = 0) {
  const trigger = menuTrigger(page, i)
  const item = menuOf(trigger).getByRole("button", { name })
  await expect(async () => {
    await stillBox(trigger)
    await trigger.hover()
    await expect(item).toBeVisible({ timeout: 1000 })
  }).toPass()
  return item
}

// i 番目のステージのフッタメニューのボタン name を押す。重いときは、止まって見えたあとに下の行が動いてメニューが下がることがあるので、押せるまで乗せ直す
export async function pickFromMenu(page: Page, name: string, i = 0) {
  await expect(async () => {
    await (await fromMenu(page, name, i)).click({ timeout: 2_000 })
  }).toPass()
}
