// 書庫で、ブックの中のページを確かめてから消す

import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { storedBooks } from "./helpers/stored"

test("書庫で、ブックの中のページを右クリックのメニューの「削除…」か Delete で、確かめてから消す。消したあとの Ctrl+Z で戻る（消した行が無くなっても、焦点は書庫に残る）", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const books = (await storedBooks(page.request)) as { id: string; title: string }[]
  const first = books[0]!
  const added = await aiPerform(page, {
    action: "@matomezu/base:page-add",
    args: { type: "@matomezu/markdown:markdown", title: "消す試しのページ" },
    on: { book: first.id },
  })
  expect(added).toMatchObject({ ok: true })
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  await tree.getByRole("button", { name: `${first.title} の中を出す` }).click()
  const row = tree.getByRole("button", { name: "消す試しのページ", exact: true })
  const dialog = page.getByRole("dialog")
  // 右クリックのメニューから
  await row.click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "削除…" }).click()
  await expect(dialog).toContainText("消す試しのページ: ページと中身が消えます")
  await dialog.getByRole("button", { name: "削除" }).click()
  await expect(row).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(row).toHaveCount(1)
  // 選んで Delete（クリックで出る「開く／分割で開く」は閉じる）
  await row.click()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await page.keyboard.press("Delete")
  await dialog.getByRole("button", { name: "削除" }).click()
  await expect(row).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(row).toHaveCount(1)
})

test.describe("スクラップで使っているページを完全に消す", () => {
  // 「元の図」の「機能の図」を、「使う側」の 6 枚のページがスクラップで指す
  const scrap = { page: "used-target", area: { x: 0, y: 0, w: 200, h: 100 }, scale: 1 }
  const users = [1, 2, 3, 4, 5, 6].map(n =>
    drawingPage(`used-by-${n}`, {
      title: `図 ${n}`,
      items: [{ id: `s${n}`, item: "@matomezu/scrap:shape-scrap-box", x: 20, y: 20, props: scrap }],
    }),
  )
  test.use({
    // 2 冊の並びは、値と設定の組 [値, {}] で渡す（そのままだと 2 冊目を設定と読む）
    books: [
      [
        testBook("used-source", "元の図", [drawingPage("used-target", { title: "機能の図" })]),
        testBook("used-users", "使う側", users),
      ],
      {},
    ],
  })

  test("確かめに、消えるページと使っている所を並べる。5 行を超えた分は「ほか N か所」にまとめる", async ({ page }) => {
    await page.goto("/")
    await page.bringToFront()
    expect(
      await aiPerform(page, { action: "@matomezu/base:entry-trash", args: { entry: "used-source" } }),
    ).toMatchObject({
      ok: true,
    })
    await openLibraryScreen(page)
    await page
      .getByRole("navigation", { name: "フォルダ" })
      .getByRole("button", { name: "ゴミ箱", exact: true })
      .click()
    const row = page.getByRole("list", { name: "ゴミ箱" }).getByRole("listitem").filter({ hasText: "元の図" })
    await row.getByRole("button").first().click()
    await row.getByRole("button", { name: "完全に消す" }).click()
    const purge = page.getByRole("alertdialog", { name: "「元の図」が完全に消えます" })
    await expect(purge).toContainText("スクラップで使っている所（6）")
    await expect(purge).toContainText("消すと「No Data」と描かれます")
    for (const n of [1, 2, 3, 4, 5]) await expect(purge).toContainText(`機能の図 ← 使う側 › 図 ${n}`)
    await expect(purge).not.toContainText("図 6")
    await expect(purge).toContainText("ほか 1 か所")
    await purge.getByRole("button", { name: "キャンセル" }).click()
  })
})
