// サンプル: 書庫ホームのドキュメントの下のサンプル（システムフォルダ）に入ると、作例がページのタイプを見出しにしてサムネイルで並ぶ。
// 書庫のツリーでは、サンプルの下にタイプの行、その下に作例の行が出る。作例の行を押すと右に大きく見るだけに出て、
// 「書庫に写す」で、今日の日付フォルダに普通のページとして写り、ブックスクリーンで開く。
// ほかの作例（表）を描くグラフの作例は、その表の作例を読んで描く
import { expect, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { libraryTree } from "./helpers/scrap"

test("サンプルに入ると作例がタイプごとにサムネイルで並び、ツリーの作例の行を押すと大きく出て、写すとブックスクリーンで開く", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await expect(home.getByRole("button").nth(8)).toHaveText("サンプル")
  await home.getByRole("button", { name: "サンプル" }).dblclick()
  const thumbs = page.locator("[data-example]")
  await expect(thumbs.first()).toBeVisible()
  expect(await thumbs.count()).toBeGreaterThanOrEqual(8)
  await expect(page.getByRole("heading", { name: "フローチャート" })).toBeVisible()

  // ツリー: サンプル › フローチャート › 分岐
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "フローチャート の中を出す" }).click()
  const branch = tree.locator("[data-shown-row]").filter({ hasText: "分岐" })
  await branch.click()
  const look = page.locator("[data-example-look]")
  await expect(look).toBeVisible()
  await expect(look).toContainText("分岐")

  // 写すと、ブックスクリーンで開く（今日の日付フォルダの、ブックの外のページ）
  await look.getByRole("button", { name: "書庫に写す" }).click()
  await expect(page.getByRole("button", { name: /^置き場所: ドキュメント › \d{4}-\d{2}-\d{2}$/ })).toBeVisible()
})

test("サムネイルは見える所の近くだけ描き、押すと大きく出す。ツリーでタイプの行を押すとそのタイプだけに絞り、書庫の検索で見つけた作例も大きく出す", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  const thumbs = page.locator("[data-example]")
  await expect(thumbs.first().locator("[data-example-drawn]")).toBeVisible()
  // 見える所から遠いサムネイルは、まだ描かない
  expect(await page.locator("[data-example-drawn]").count()).toBeLessThan(await thumbs.count())
  await page.screenshot({ path: "test-results/examples-list.png" })

  // サムネイルを押すと大きく出る（ページは右の広さに収まり、下にいつ使うかが見える）
  await thumbs.filter({ hasText: "繰り返し" }).click()
  const look = page.locator("[data-example-look]")
  await expect(look).toContainText("繰り返し")
  await expect(look.locator("[data-example-drawn]")).toBeVisible()
  await expect(look.getByText("条件を満たすまで同じ手順を回すとき")).toBeInViewport()
  // いつ使うかの横の「？」を押すと、作例が AI の参考の図だと吹き出しで出る（設定の画面と同じボタン）
  await look.getByRole("button", { name: "繰り返し" }).click()
  await expect(page.getByRole("note")).toHaveText("AIが図を書くときの参考にするサンプル図です")
  await page.screenshot({ path: "test-results/examples-look.png" })

  // ツリーでタイプの行を押すと、そのタイプの作例だけになる
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "マークダウン", exact: true }).click()
  await expect(look).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 3 }).filter({ hasNot: page.getByText("書庫") })).toHaveText([
    "マークダウン",
  ])
  // 紙を置かないタイプ（マークダウン）のサムネイルは、幅に合わせて上の部分を切り出す（サムネイルの枠の幅いっぱい・高さいっぱい）
  const drawn = (await thumbs.first().locator("[data-example-drawn]").boundingBox())!
  expect([Math.round(drawn.width), Math.round(drawn.height)]).toEqual([240, 170])
  await page.screenshot({ path: "test-results/examples-markdown.png" })

  // 書庫の検索で見つけた作例は、押すとツリーのその行を選び、開くと（ダブルクリック）大きく出る
  await page.getByRole("textbox", { name: "名前で検索" }).fill("分岐")
  await page.keyboard.press("Enter")
  const found = page.getByRole("list", { name: "見つかった物" }).getByRole("button")
  await expect(found).toHaveText([/分岐/])
  await found.click()
  await expect(tree.locator("[data-shown-row]").filter({ hasText: "分岐" })).toHaveAttribute("aria-pressed", "true")
  await found.dblclick()
  await expect(look).toContainText("分岐")
})

test("HTML の作例はステージと同じく文書を 1 つの枠に続けて描き、大きく出したあとにマークダウンの作例を大きく出しても、描けずに止まらない", async ({
  page,
}) => {
  const errors: string[] = []
  page.on("pageerror", e => errors.push(e.message))
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  const thumbs = page.locator("[data-example]")
  const look = page.locator("[data-example-look]")
  // HTML は、印刷区画に切らずに、文書を 1 つの枠に描く
  await thumbs.filter({ hasText: "画面の案" }).click()
  await expect(look.locator("[data-example-drawn] iframe").first().contentFrame().locator("body")).toContainText(
    "アカウントを作る",
  )
  await expect(look.locator("[data-example-drawn] iframe")).toHaveCount(1)
  await expect(look.locator("[data-html-cut]")).toHaveCount(0)
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "マークダウン の中を出す" }).click()
  await tree.locator("[data-shown-row]").filter({ hasText: "議事録" }).click()
  await expect(look).toContainText("議事録")
  await expect(look.locator("[data-example-drawn]")).toContainText("決まった事")
  // 縮めて見せても、最後の節まで描いた広さの中に描く（測るのは紙の上の長さ）
  const clip = (await look.locator("[data-example-drawn] article").locator("..").boundingBox())!
  const last = (await look.locator("[data-example-drawn] article").getByText("残った作業").boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(clip.y + clip.height)
  expect(errors).toEqual([])
})

test("表の作例を描くグラフの作例は、サンプルでその表を読んで描く（No Data にならない）", async ({ page }) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  await page.locator("[data-example]").filter({ hasText: "数字を見て相談する" }).click()
  const look = page.locator("[data-example-look]")
  await expect(look.locator("[data-example-drawn]")).toBeVisible()
  await expect(look.locator("[data-example-drawn]")).toContainText("158")
  await expect(look.locator("[data-example-drawn]")).toContainText("ログインできない")
  await expect(look.locator("[data-example-drawn]").getByText("No Data")).toHaveCount(0)
  await page.screenshot({ path: "test-results/examples-chart.png" })
})

test("データセットの作例は、サムネイルでは表の全体が枠に収まり、大きく見る所では等倍で、どちらも白紙でなく表が見える", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  // システムフォルダの「データセット」が先に並ぶので、サンプルの中の方（後ろ）を押す
  await libraryTree(page).getByRole("button", { name: "データセット", exact: true }).last().click()
  const thumbs = page.locator("[data-example]")
  await expect(thumbs).toHaveCount(3)
  await expect(page.getByText("図面に置くチャートの元になる表です")).toBeVisible()
  const table = thumbs.first().locator("table")
  await expect(table.getByText("案 A 自社で作る")).toBeVisible()
  const small = (await table.boundingBox())!
  expect(small.width).toBeGreaterThan(200)
  expect(small.width).toBeLessThanOrEqual(240)
  expect(small.height).toBeLessThanOrEqual(170)
  await page.screenshot({ path: "test-results/examples-dataset-list.png" })

  await thumbs.first().click()
  const look = page.locator("[data-example-look]")
  // 等倍: 行の高さは、データセットのページと同じ 28px
  await expect(look.getByText("守りやすさ")).toBeVisible()
  expect((await look.locator("tbody tr").first().boundingBox())!.height).toBeCloseTo(28, 0)
  await page.screenshot({ path: "test-results/examples-dataset-look.png" })
})

test("暗い OS でも図面のサンプルはプレビューでも書庫に写した後も白い紙で開く", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  await page.locator("[data-example]").filter({ hasText: "AWS のサーバーレス API" }).click()
  const look = page.locator("[data-example-look]")
  await expect(look.locator("[data-example-drawn]")).toBeVisible()
  await expect(look.locator("[data-example-drawn] > span > div")).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await look.getByRole("button", { name: "書庫に写す" }).click()
  await expect(page.locator("[data-paper-surface]")).toBeVisible()
  await expect(page.locator("[data-paper-surface]")).toHaveCSS("background-color", "rgb(255, 255, 255)")
})
