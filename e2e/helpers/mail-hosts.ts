// 人への郵便の相手: 常駐の居ないペアリングしたホスト
import { expect, type Page } from "@playwright/test"
import { userPerform } from "./ai"
import { openSettings, settingsDialog } from "./settings"
import { CONTROL_CENTER_URL } from "./url"

export const TARO_HOST = "a1c9".repeat(16)

// ユーザー名を決めてホストとつなぐを入にし、相手の常駐の居ないペアリングしたホスト taro を、アドレス addr で足す
export async function readyToMail(page: Page, addr = "127.0.0.1:1") {
  await page.goto(CONTROL_CENTER_URL)
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "全体" }).click()
  await dialog.getByRole("button", { name: "変える" }).click()
  const naming = page.getByRole("dialog", { name: "ユーザー名とアバター" })
  await naming.getByLabel("ユーザー名").fill("alice")
  await naming.getByRole("button", { name: "確定" }).click()
  await expect(naming).toBeHidden()
  await dialog.getByRole("tab", { name: "ネットワーク" }).click()
  await dialog.getByRole("switch", { name: "ホストとつなぐ" }).click()
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await userPerform(
    page,
    "@matomezu/network:paired-host-add",
    { hostId: TARO_HOST, name: "desk", userName: "taro", addr },
    undefined,
    { lang: "ja" },
  )
  await expect(page.getByRole("button", { name: "taro へ郵便を書く" })).toBeVisible()
}
