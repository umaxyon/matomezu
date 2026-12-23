// 書庫から写した AWS の作例が、印刷と持ち出した HTML でもアイコンを保つことを確かめる。
import { expect, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { rightSidePanel } from "./helpers/side-panel"
import { pickFromMenu } from "./helpers/stage-menu"

for (const [name, label, count] of [
  ["AWS のサーバーレス API", "Amazon DynamoDB", 5],
  ["VPN で社内とつなぐ AWS の Web アプリ", "Amazon CloudFront", 18],
] as const) {
  test(`AWS の作例「${name}」を写して印刷し、HTML でも読める`, { tag: "@chromium" }, async ({ page, context }) => {
    await page.setViewportSize({ width: 1500, height: 1100 })
    await page.goto("/")
    await page.bringToFront()
    await openLibraryScreen(page)
    await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
    await page.locator("[data-example]").filter({ hasText: name }).click()
    await page.locator("[data-example-look]").getByRole("button", { name: "書庫に写す" }).click()
    await expect(page.getByRole("button", { name: /^置き場所: ドキュメント/ })).toBeVisible()
    await pickFromMenu(page, "印刷プレビュー")
    const sheet = page.locator("[data-sheet]")
    await expect(sheet).toHaveCount(1)
    await expect(sheet).toContainText(label)
    await expect(rightSidePanel(page).getByRole("button", { name: "幅に合わせる" })).toBeDisabled()
    await expect(sheet).toBeInViewport({ ratio: 0.98 })
    await sheet.screenshot({ path: test.info().outputPath("preview.png") })
    await expect(sheet.locator("img")).toHaveCount(count)
    await page.emulateMedia({ media: "print" })
    const output = page.locator("[data-print-output]")
    await expect(output).toHaveAttribute("data-print-output", "1")
    await expect(output.locator("img")).toHaveCount(count)
    await expect(
      output
        .locator("svg")
        .filter({ has: page.locator("polyline") })
        .first(),
    ).toBeVisible()
    const pdf = await page.pdf({
      path: test.info().outputPath("print.pdf"),
      preferCSSPageSize: true,
      printBackground: true,
    })
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length).toBe(1)
    await page.emulateMedia({ media: "screen" })
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      rightSidePanel(page).getByRole("button", { name: "HTML で書き出す" }).click(),
    ])
    const path = test.info().outputPath("aws.html")
    await download.saveAs(path)
    const viewer = await context.newPage()
    await viewer.route("http://**/*", route => route.abort())
    await viewer.route("https://**/*", route => route.abort())
    await viewer.goto(`file://${path}`)
    await expect(viewer.locator("body")).toContainText(label)
    await expect(viewer.locator("img")).toHaveCount(count)
    await viewer
      .locator("img")
      .evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())))
  })
}
