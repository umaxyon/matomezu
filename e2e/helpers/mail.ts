// 郵便箱の e2e の補助
import type { Page } from "@playwright/test"

// 郵便箱の画面
export const mailboxPane = (page: Page) => page.getByRole("region", { name: "郵便箱" })

// 郵便箱の画面のうち、見えている物
export const visibleMailboxPane = (page: Page) => mailboxPane(page).locator("visible=true")

// 郵便箱の画面で選んだ郵便
export const letter = (page: Page) => mailboxPane(page).locator("article")
