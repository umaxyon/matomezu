// クエスチョンの問いの画面: 問いの文はマークダウンで描き、題と文はなぞって選べる。説明のページは、問いの文の下の札から開く
import { expect, test } from "./fixtures"
import { aiPerform, fullIds } from "./helpers/ai"
import { dragSelect } from "./helpers/text-drag"
import { openFirstBook, stagesUrl } from "./helpers/url"

test("問いの文の **太字** は太字で出て、題と文はなぞって選べる。説明のページの札を押して［開く］を選ぶと、そのページを開く", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  const made = await aiPerform(page, {
    action: "@matomezu/base:worker-page-add",
    args: { type: "@matomezu/markdown:markdown", title: "前提の説明", fields: { text: "# 前提" } },
  })
  expect(made, JSON.stringify(made)).toMatchObject({ ok: true })
  const detail = (made.result as { page: string }).page
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "配置の相談",
      questions: [{ title: "配置の問い", question: "一覧の列は**どちら**に置きますか", detail }],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(stagesUrl([{ book, page: pages[0] }]))
  const bold = page.locator("strong", { hasText: "どちら" })
  await expect(bold).toBeVisible()
  await expect(page.getByText("**どちら**")).toHaveCount(0)

  const selected = () => page.evaluate(() => String(document.getSelection()))
  const title = page.getByRole("heading", { name: "配置の問い" })
  const box = (await title.boundingBox())!
  await dragSelect(
    page,
    { x: box.x + 1, y: box.y + box.height / 2 },
    { x: box.x + box.width - 1, y: box.y + box.height / 2 },
  )
  await expect.poll(selected).toContain("配置の問い")
  const text = (await bold.locator("xpath=ancestor::p[1]").boundingBox())!
  await dragSelect(
    page,
    { x: text.x + 1, y: text.y + text.height / 2 },
    { x: text.x + text.width - 1, y: text.y + text.height / 2 },
  )
  await expect.poll(selected).toContain("どちら")

  await page.getByRole("button", { name: /詳しくは\s*前提の説明/ }).click()
  await page.getByRole("menuitem", { name: "開く", exact: true }).click()
  await expect(page.getByRole("heading", { name: "前提", exact: true })).toBeVisible()
})
