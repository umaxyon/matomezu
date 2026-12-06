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

test("縮図は見える所の近くだけ描き、押すと大きく出す。ツリーでタイプの行を押すとそのタイプだけに絞り、書庫の検索で見つけた作例も大きく出す", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  const thumbs = page.locator("[data-example]")
  await expect(thumbs.first().locator("[data-example-drawn]")).toBeVisible()
  // 見える所から遠い縮図は、まだ描かない
  expect(await page.locator("[data-example-drawn]").count()).toBeLessThan(await thumbs.count())
  await page.screenshot({ path: "test-results/examples-list.png" })

  // 縮図を押すと大きく出る（ページは右の広さに収まり、下にいつ使うかが見える）
  await thumbs.filter({ hasText: "繰り返し" }).click()
  const look = page.locator("[data-example-look]")
  await expect(look).toContainText("繰り返し")
  await expect(look.locator("[data-example-drawn]")).toBeVisible()
  await expect(look.getByText("条件を満たすまで同じ手順を回すとき")).toBeInViewport()
  await page.screenshot({ path: "test-results/examples-look.png" })

  // ツリーでタイプの行を押すと、そのタイプの作例だけになる
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "マークダウン", exact: true }).click()
  await expect(look).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 3 }).filter({ hasNot: page.getByText("書庫") })).toHaveText([
    "マークダウン",
  ])
  await page.screenshot({ path: "test-results/examples-markdown.png" })

  // 書庫の検索で見つけた作例は、押すとツリーのその行を選び、開くと（ダブルクリック）大きく出る
  await page.getByRole("textbox", { name: "名前で検索" }).fill("分岐")
  await page.keyboard.press("Enter")
  const found = page.getByRole("list", { name: "見つかった物" }).getByRole("button")
  await expect(found).toHaveText([/分岐/])
  await found.click()
  await expect(tree.locator("[data-record]").filter({ hasText: "分岐" })).toHaveAttribute("aria-pressed", "true")
  await found.dblclick()
  await expect(look).toContainText("分岐")
})

test("スライドの作例を写すと、新しいバインダの 1 枚目になって開く", async ({ page }) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "スライド", exact: true }).click()
  const slide = page.locator("[data-example]").first()
  await slide.click()
  const look = page.locator("[data-example-look]")
  await expect(look.locator("[data-example-drawn]")).toBeVisible()
  await page.screenshot({ path: "test-results/examples-slide.png" })
  await look.getByRole("button", { name: "ドキュメントに写す" }).click()
  await expect(page.getByRole("button", { name: /^置き場所: ドキュメント › \d{4}-\d{2}-\d{2}/ })).toBeVisible()
  await page.screenshot({ path: "test-results/examples-slide-copied.png" })
})
