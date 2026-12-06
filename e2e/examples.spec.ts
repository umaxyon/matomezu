// サンプル: 書庫ホームのドキュメントの下のサンプル（システムフォルダ）に入ると、作例がページのタイプを見出しにして縮図で並ぶ。
// 書庫のツリーでは、サンプルの下にタイプの行、その下に作例の行が出る。作例の行を押すと右に大きく見るだけに出て、
// 「ドキュメントに写す」で、今日の日付フォルダに普通のページとして写り、ブックスクリーンで開く
import { expect, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { libraryTree } from "./helpers/scrap"

test("サンプルに入ると作例がタイプごとに縮図で並び、ツリーの作例の行を押すと大きく出て、写すとブックスクリーンで開く", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await expect(home.getByRole("button").nth(1)).toHaveText("サンプル")
  await home.getByRole("button", { name: "サンプル" }).dblclick()
  const thumbs = page.locator("[data-example]")
  await expect(thumbs.first()).toBeVisible()
  expect(await thumbs.count()).toBeGreaterThanOrEqual(8)
  await expect(page.getByRole("heading", { name: "フローチャート" })).toBeVisible()

  // ツリー: サンプル › フローチャート › 分岐
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "フローチャート の中を出す" }).click()
  const branch = tree.locator("[data-record]").filter({ hasText: "分岐" })
  await branch.click()
  const look = page.locator("[data-example-look]")
  await expect(look).toBeVisible()
  await expect(look).toContainText("分岐")

  // 写すと、ブックスクリーンで開く（今日の日付フォルダの、ブックの外のページ）
  await look.getByRole("button", { name: "ドキュメントに写す" }).click()
  await expect(page.getByRole("button", { name: /^置き場所: ドキュメント › \d{4}-\d{2}-\d{2}$/ })).toBeVisible()
})
