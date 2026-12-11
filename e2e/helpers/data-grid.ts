// データの手助け: データセットのページとチャートの編集のダイアログの格子を書く（列の設定で列を決め、選んだセルから打って表を埋める）と、
// 用意の口（利用者として行うアクション）でデータセットを作り、置いたチャートに指させる

import { expect, type Locator, type Page } from "../fixtures"
import { userPerform } from "./ai"
import { storedBooks } from "./stored"

// チャートの編集のダイアログ
export const dataDialog = (page: Page): Locator => page.getByRole("dialog", { name: "チャートの編集" })

// データセットのページを開いた窓（格子と、上の帯の列の設定・インポートは、窓に 1 つ）
export const datasetSheet = (page: Page): Locator => page.locator("body")

// 行 row・列 col のセル（0 から）
export const cellAt = (where: Locator, row: number, col: number): Locator =>
  where.locator(`td[data-row="${row}"][data-col="${col}"]`)

// 列の設定を開き、今の列を全部消してから、列 columns（名前と型）を足して決める
export async function setColumns(
  page: Page,
  where: Locator,
  columns: readonly (readonly [name: string, type: "number" | "text"])[],
): Promise<void> {
  await where.getByRole("button", { name: "列の設定…" }).click()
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
export async function typeCells(page: Page, where: Locator, rows: readonly (readonly string[])[]): Promise<void> {
  await cellAt(where, 0, 0).click()
  const cells = rows.flat()
  for (const [i, v] of cells.entries()) {
    await page.keyboard.type(v)
    if (i < cells.length - 1) await page.keyboard.press("Tab")
  }
  await page.keyboard.press("ArrowUp")
}

const DATASETS = "@matomezu/data:datasets"
const DATASET = "@matomezu/data:dataset"

// データセットのフォルダの id
async function datasetsFolder(page: Page): Promise<string> {
  const folders = (await (await page.request.get("/api/data")).json()).folders as {
    id: string
    folder: { systemFolder?: string }
  }[]
  const found = folders.find(f => f.folder.systemFolder === DATASETS)
  if (found === undefined) throw new Error("no datasets folder")
  return found.id
}

type Column = { name: string; type: "number" } | { name: string; type: "text" }

// データセットのフォルダに、名前 title（ほかのテストと重ならないよう末尾に印を付ける）・列 columns・行 rows のデータセットを作り、ページの id を返す
export async function addDataset(
  page: Page,
  title: string,
  columns: readonly Column[],
  rows: readonly (readonly (string | number)[])[],
): Promise<string> {
  const done = await userPerform<{ page: string }>(page, "@matomezu/base:page-create", {
    type: DATASET,
    folder: await datasetsFolder(page),
    title: `${title} ${crypto.randomUUID().slice(0, 8)}`,
    fields: { columns, rows: rows.map(cells => ({ cells })) },
  })
  if (!done.ok || done.result === undefined) throw new Error(`could not add a dataset: ${JSON.stringify(done)}`)
  return done.result.page
}

// 最初のブックの最初のページ（openFirstBook で開くページ）の id
async function firstPage(page: Page): Promise<string> {
  const first = (await storedBooks(page.request))[0] as { lineup: { id: string }[] }
  return first.lineup[0]!.id
}

// 置いたチャート data に、データセット dataset を指させる（チャートが常駐に届くまで待つ）
export async function pointChart(page: Page, data: Locator, dataset: string): Promise<void> {
  const item = (await data.getAttribute("data-item")) as string
  const on = { page: await firstPage(page) }
  await expect
    .poll(async () => (await userPerform(page, "@matomezu/paper:item-update", { item, props: { dataset } }, on)).ok)
    .toBe(true)
}

// 月（文字）と売上・目標（数）のデータセット
export const MONTHS = {
  columns: [
    { name: "月", type: "text" },
    { name: "売上", type: "number" },
    { name: "目標", type: "number" },
  ] satisfies Column[],
  rows: [
    ["1月", 12, 15],
    ["2月", 30, 20],
    ["3月", 22, 25],
  ],
}
