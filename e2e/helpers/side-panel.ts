// ステージの左右のサイドパネル（開いている間だけ見える）
import type { Page } from "@playwright/test"

export const leftSidePanel = (page: Page) => page.getByRole("complementary", { name: "左サイドパネル" })

export const rightSidePanel = (page: Page) => page.getByRole("complementary", { name: "右サイドパネル" })
