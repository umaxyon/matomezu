// HTML の書き出し: 印刷プレビューの［HTML で書き出す］で、並べた紙を読むだけの HTML のファイル 1 つにして落とす。
// 落としたファイルは、外への要求を全部断っても、ページタブで替えられ、画像（data: の物も、アセットの物も）と字（Noto Sans JP）が出て、何も読みに行かない。外へのリンクは、動かさずに押すと新しいタブで開く
import { readFile } from "node:fs/promises"
import { testBook, testPage } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { afterFrames } from "./helpers/frames"
import { openLibraryScreen } from "./helpers/library"
import { rightSidePanel } from "./helpers/side-panel"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

// 赤い 1px の PNG
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="

test.use({
  books: [
    testBook("b1", "見本の本", [
      testPage("@matomezu/markdown:markdown", "m1", { title: "概要", text: "# 概要の見出し\n\n説明の文" }),
      testPage("@matomezu/html:html", "h1", {
        title: "手順",
        html: `<html><body><p>手順の文</p><p><a href="https://example.com/doc">外の資料</a></p><img alt="印" src="${PNG}" width="40" height="40"></body></html>`,
      }),
    ]),
  ],
})

test("書き出した HTML は、外を読まずに開け、ページタブで替えられ、画像と字が出て、外へのリンクは押すと新しいタブで開く", {
  tag: "@chromium",
}, async ({ page, context }) => {
  await openFirstBook(page)
  await pickFromMenu(page, "印刷プレビュー")
  const panel = rightSidePanel(page)
  const button = panel.getByRole("button", { name: "HTML で書き出す" })
  await expect(button).toBeEnabled()
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()])
  expect(download.suggestedFilename()).toBe("見本の本.html")
  const file = test.info().outputPath("export.html")
  await download.saveAs(file)

  const { viewer, asked } = await openBlocked(await context.newPage(), file)
  const tabs = viewer.getByRole("tab")
  await expect(tabs).toHaveText(["概要", "手順"])
  await expect(viewer.locator(".mz-tab:not([hidden])")).toContainText("概要の見出し")
  await expect.poll(() => viewer.evaluate(() => document.fonts.check("16px 'Noto Sans JP'", "概要の見出し"))).toBe(true)

  // 書き出したファイルを刷っても、中身が出る（刷る物のほかを隠す、画面の印刷の規則は写さない）
  await viewer.emulateMedia({ media: "print" })
  await expect(viewer.getByText("概要の見出し").first()).toBeVisible()
  await viewer.emulateMedia({ media: "screen" })

  await tabs.nth(1).click()
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true")
  const frame = viewer.frameLocator(".mz-tab:not([hidden]) iframe")
  await expect(frame.locator("p").first()).toHaveText("手順の文")
  await expect.poll(() => frame.locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1)

  // 枠の中の外へのリンクは、動かさずに押すと新しいタブで開き、ドラッグでは開かない
  await context.route("https://example.com/**", route => route.fulfill({ contentType: "text/html", body: "<p>外</p>" }))
  const link = await frame.locator("a").boundingBox()
  if (!link) throw new Error("no link")
  const [opened] = await Promise.all([
    context.waitForEvent("page"),
    viewer.mouse.click(link.x + link.width / 2, link.y + link.height / 2),
  ])
  await expect.poll(() => opened.url()).toContain("https://example.com/doc")
  await opened.close()
  let more = 0
  context.on("page", () => more++)
  await viewer.mouse.move(link.x + link.width / 2, link.y + link.height / 2)
  await viewer.mouse.down()
  await viewer.mouse.move(link.x + link.width / 2 + 40, link.y + link.height / 2 + 40, { steps: 4 })
  await viewer.mouse.up()
  await afterFrames(viewer)
  expect(more).toBe(0)

  // 拡大縮小の帯の＋で倍率が上がる
  const shown = viewer.locator(".mz-zoom output")
  const before = await shown.textContent()
  await viewer.getByRole("button", { name: "拡大" }).click()
  await expect(shown).not.toHaveText(before ?? "")
  expect(asked).toEqual([])
})

test("画像のページを書き出すと、アセットの画像を中に入れ、タブは出さない", { tag: "@chromium" }, async ({
  page,
  context,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await home.getByRole("button", { name: "画像", exact: true }).click({ button: "right" })
  const picked = page.waitForEvent("filechooser")
  await page.getByRole("menu").getByRole("menuitem", { name: "画像を取り込む…" }).click()
  await (await picked).setFiles([
    { name: "写真.png", mimeType: "image/png", buffer: Buffer.from(PNG.split(",")[1] ?? "", "base64") },
  ])
  await home.getByRole("button", { name: "画像", exact: true }).dblclick()
  await page.getByRole("list", { name: "画像 の中身" }).getByRole("button", { name: "写真", exact: true }).dblclick()
  await pickFromMenu(page, "印刷プレビュー")
  const button = rightSidePanel(page).getByRole("button", { name: "HTML で書き出す" })
  await expect(button).toBeEnabled()
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()])
  expect(download.suggestedFilename()).toBe("写真.html")
  const file = test.info().outputPath("image.html")
  await download.saveAs(file)

  const { viewer, asked } = await openBlocked(await context.newPage(), file)
  await expect(viewer.locator(".mz-world")).toBeVisible()
  await expect(viewer.getByRole("tab")).toHaveCount(0)
  const img = viewer.locator(".mz-tab img")
  await expect(img).toHaveAttribute("src", /^data:image\/png;base64,/)
  await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1)
  expect(asked).toEqual([])
})

// HTML のページは、画面で出ない物を書き出しにも入れない
const OTHER_TEXT = "ほかの本の中の文"
test.describe("画面の API を指す画像", () => {
  test.use({
    books: [
      [
        testBook("b1", "見本の本", [
          testPage("@matomezu/html:html", "h1", {
            title: "手順",
            html: `<html><head><style>p { background: url(/api/data) }</style></head><body><p style="background-image: url(/api/data)">手順の文</p><img alt="印" src="/api/data"><img alt="点" src="${PNG}"></body></html>`,
          }),
        ]),
        testBook("b2", "ほかの本", [
          testPage("@matomezu/markdown:markdown", "m2", { title: "ほかの頁", text: OTHER_TEXT }),
        ]),
      ],
      { scope: "test" },
    ],
  })

  test("HTML のページの画像と CSS が画面の API を指しても、書き出したファイルにその中身を入れない", {
    tag: "@chromium",
  }, async ({ page }) => {
    await openFirstBook(page)
    await pickFromMenu(page, "印刷プレビュー")
    const button = rightSidePanel(page).getByRole("button", { name: "HTML で書き出す" })
    await expect(button).toBeEnabled()
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()])
    const file = test.info().outputPath("api.html")
    await download.saveAs(file)
    const html = await readFile(file, "utf8")
    const contents = [...html.matchAll(/data:([^;,"]*);base64,([A-Za-z0-9+/=]+)/g)].map(m => ({
      type: m[1],
      text: Buffer.from(m[2] ?? "", "base64").toString("utf8"),
    }))
    expect(contents.filter(c => c.text.includes(OTHER_TEXT)).map(c => c.type)).toEqual([])
    expect(html).toContain(PNG)
  })
})

// 落としたファイル file を、外への要求を全部断って開く（拡張子 .html の名前に置いた物。無いとブラウザは HTML として開かない）。
// asked は、ファイルのほかに求めた url
async function openBlocked(viewer: Page, file: string): Promise<{ viewer: Page; asked: string[] }> {
  const asked: string[] = []
  await viewer.route("**/*", route => {
    if (route.request().url().startsWith("file:")) return route.fallback()
    asked.push(route.request().url())
    return route.abort()
  })
  await viewer.goto(`file://${file}`)
  return { viewer, asked }
}
