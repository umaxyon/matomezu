// ワークルームのノートのページ: 行を書くダイアログは、文と置き場にラベルがあり、文の中の Ctrl+Enter で保存する。上限を超えれば保存できない
import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"

test("ノートの行を足すダイアログは、文の Enter で改行し、Ctrl+Enter で保存する。上限を超えれば、超えた字数を出して保存しない", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const added = await aiPerform(page, {
    action: "@matomezu/workroom-note:note-line-add",
    args: { kind: "workroom", text: "前からある行" },
  })
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true })
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "ワークルーム" }).dblclick()
  await page.getByRole("list", { name: "ワークルーム の中身" }).getByRole("button", { name: "e2e" }).dblclick()
  const book = page.getByRole("list", { name: "e2e の中身" }).getByRole("button")
  await book.click()
  // 押した行の吹き出しが出るのを待って閉じる（出る前の dblclick は、遅れて出る吹き出しに焦点を取られる）
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toHaveCount(0)
  await book.dblclick()
  await expect(page.getByText("前からある行")).toBeVisible()

  await page.getByRole("button", { name: "＋ 行を足す" }).click()
  const dialog = page.getByRole("dialog", { name: "行を足す" })
  const text = dialog.getByRole("textbox", { name: "文", exact: true })
  await expect(text).toBeFocused()
  await expect(dialog.getByRole("combobox", { name: "置き場" })).toHaveValue("workroom")

  await text.fill("字".repeat(3100))
  await expect(dialog.getByText(/字超えます$/)).toBeVisible()
  await expect(dialog.getByRole("button", { name: "保存" })).toBeDisabled()
  await page.keyboard.press("Control+Enter")
  await expect(dialog).toBeVisible()

  await text.fill("足した行")
  await page.keyboard.press("Enter")
  await page.keyboard.type("二行目")
  await expect(text).toHaveValue("足した行\n二行目")
  await page.keyboard.press("Control+Enter")
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole("listitem").filter({ hasText: "二行目" })).toBeVisible()
})
