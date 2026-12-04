// データの編集のダイアログの格子を書く手助け: 列の設定で列を決め、選んだセルから打って表を埋める
import { expect, type Locator, type Page } from "../fixtures"

// データの編集のダイアログ
export const dataDialog = (page: Page): Locator => page.getByRole("dialog", { name: "データの編集" })

// 行 row・列 col のセル（0 から）
export const cellAt = (dialog: Locator, row: number, col: number): Locator =>
  dialog.locator(`td[data-row="${row}"][data-col="${col}"]`)

// 列の設定を開き、今の列を全部消してから、列 columns（名前と型）を足して決める
export async function setColumns(
  page: Page,
  dialog: Locator,
  columns: readonly (readonly [name: string, type: "number" | "text"])[],
): Promise<void> {
  await dialog.getByRole("button", { name: "列の設定…" }).click()
  const modal = page.getByRole("dialog", { name: "列の設定" })
  const remove = modal.getByRole("button", { name: "列を消す" })
  while ((await remove.count()) > 0) await remove.first().click()
  for (const [i, [name, type]] of columns.entries()) {
    await modal.getByRole("button", { name: "＋ 列を足す" }).click()
    await modal.getByLabel("列の名前").nth(i).fill(name)
    await modal.getByLabel("列の型").nth(i).selectOption(type)
  }
  await modal.getByRole("button", { name: "確定" }).click()
  await expect(modal).toBeHidden()
}

// 左上のセルを押し、行 rows のセルを左から打って Tab で進める（行の端の Tab は次の行へ、足りなければ足す）。最後のセルは ↑ で決める（Tab・Enter だと行が増える）
export async function typeCells(page: Page, dialog: Locator, rows: readonly (readonly string[])[]): Promise<void> {
  await cellAt(dialog, 0, 0).click()
  const cells = rows.flat()
  for (const [i, v] of cells.entries()) {
    await page.keyboard.type(v)
    if (i < cells.length - 1) await page.keyboard.press("Tab")
  }
  await page.keyboard.press("ArrowUp")
}
