// 設定画面の「プラグイン」のボタンと「データベース」の入力Form は、ほかの設定と同じ見た目（ブラウザの既定の見た目で出さない）
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Locator } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openSettings, settingsDialog } from "../helpers/settings"

// 立つときに読めない追加プラグイン（読めない物のフォルダを開くボタンを、問題の行に出す）
const broken = join(mkdtempSync(join(tmpdir(), "matomezu-e2e-")), "ex17")
mkdirSync(broken)
writeFileSync(
  join(broken, "matomezu.json"),
  JSON.stringify({ id: "ex17", version: "one", engine: "index.ts", ui: "ui.tsx" }),
)

test.use({
  hostArgs: ["--plugin", "test/added-plugins/ex2", "--plugin", broken],
  books: [
    {
      id: "book-1",
      title: "ブック",
      lineup: [
        {
          kind: "page",
          id: "stamp-p1",
          type: "ex17:board",
          title: "stamp-p1",
          paper: "@matomezu/base:a4",
          orientation: "landscape",
          items: [],
        },
      ],
    },
  ],
})

const lookOf = (locator: Locator) =>
  locator.evaluate(el => {
    const s = getComputedStyle(el)
    return [s.border, s.borderRadius, s.backgroundColor, s.color, s.padding, s.fontFamily]
  })

test("設定の「プラグイン」のボタンと「データベース」の入力Form は、ほかの設定と同じ見た目", async ({ page }) => {
  await page.goto("/")
  await openSettings(page)
  const dialog = settingsDialog(page)
  const control = await lookOf(dialog.getByRole("combobox", { name: "言語" }))
  const plain = await lookOf(dialog.getByRole("button", { name: "閉じる", exact: true }))

  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const plugins = dialog.getByRole("tabpanel", { name: "プラグイン" })
  for (const name of ["アンインストール", "インストール…", "開く"]) {
    const button = plugins.getByRole("button", { name, exact: true }).first()
    await button.hover() // ポインタを別のボタンに残さない
    await page.mouse.move(0, 0)
    expect(await lookOf(button), name).toEqual(plain)
  }

  await dialog.getByRole("tab", { name: "データベース" }).click()
  const database = dialog.getByRole("tabpanel", { name: "データベース" })
  expect(await lookOf(database.getByRole("textbox", { name: "置き場" }))).toEqual(control)
  expect(await lookOf(database.getByRole("spinbutton"))).toEqual(control)
})
