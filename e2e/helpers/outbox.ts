// 左サイドパネルと送信トレイの e2e の補助
import { expect, type Page } from "@playwright/test"
import { leftSidePanel } from "./side-panel"
import { pickFromMenu } from "./stage-menu"

async function openLeftPanel(page: Page) {
  await pickFromMenu(page, "左サイドパネルを開く")
  await expect(leftSidePanel(page)).toBeVisible()
}

// 送信トレイを開くボタンで左サイドパネルを開く（送信トレイのタブ）
export async function openOutbox(page: Page) {
  await openLeftPanel(page)
  await expect(leftSidePanel(page).getByRole("tab", { name: "送信トレイ" })).toHaveAttribute("aria-selected", "true")
}
