// 書庫の「開いている所をツリーで示す」: 上のブックスクリーンで開いているページの行まで、ツリーの道だけを開いてほかは閉じ、その行を選んで焦点を移す

import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { stillBox } from "./helpers/motion"
import { openFirstBook } from "./helpers/url"

test("開いている所を示すと、開いているページの行までツリーを開き、ほかのフォルダは閉じ、その行を選んで焦点を移す", async ({
  page,
}) => {
  await openFirstBook(page)
  await page.bringToFront()
  // 最初のブック b1 を、フォルダ「示しの所」へ移しておく（ツリーではまだ閉じている）
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "示しの所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into: folder } }),
  ).toMatchObject({ ok: true })
  // 下の行の置き場所の表示から、ブックスクリーンの下に書庫を出す
  await page.getByRole("button", { name: "置き場所: 示しの所" }).click()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }))
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (id: string) => tree.locator(`[data-library-row="${id}"]`)
  // ほかのブック b2 の中を出しておく
  await row("b2").locator("xpath=preceding-sibling::button[1]").click()
  await expect(row("b2-p1")).toBeVisible()
  await expect(row("p1")).toHaveCount(0)

  await page.getByRole("button", { name: "開いている所をツリーで示す" }).click()
  // 開いているページ p1 まで（書庫 → 示しの所 → b1）を開き、p1 を選んで焦点を移す
  await expect(row("p1")).toHaveAttribute("aria-pressed", "true")
  await expect(row("p1")).toBeFocused()
  // ほかに開いていた b2 は閉じる
  await expect(row("b2-p1")).toHaveCount(0)
  // 中身の一覧は、ページを入れているブックの中身
  await expect(page.getByRole("navigation", { name: "場所" }).getByRole("button")).toHaveText([
    "書庫",
    "示しの所",
    /まとめ図の構想/,
  ])
})
