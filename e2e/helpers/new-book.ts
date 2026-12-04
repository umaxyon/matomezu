// 新しいブックを作る e2e の補助
import { expect, type Locator, type Page } from "@playwright/test"
import { stillBox } from "./motion"
import { pickFromMenu } from "./stage-menu"
import { openFirstBook } from "./url"

// 画面を分け、下に出た書庫のスクリーンの「ブック新規作成」で、名前 title のブックを作って右のステージに開き（ブックは名前だけ）、
// 左のステージを閉じて右のステージを全体にし、ページタブの＋のメニューでタイプ type（ページのタイプの名前）を選んで開いた新しいページのダイアログを返す
export async function newBook(page: Page, title: string, type: string) {
  await pickFromMenu(page, "画面を分割")
  const dialog = await openNewBookDialog(page)
  await page.keyboard.type(title)
  await dialog.getByRole("button", { name: "作成" }).click()
  await page.getByRole("button", { name: "ステージを閉じる" }).first().click()
  // 下の書庫のスクリーンが右へ出ていき終えてから、ブックスクリーンが伸びる（伸びる前に開いたメニューは、伸びると閉じる）
  await expect(page.getByRole("region", { name: "書庫" })).toHaveCount(0)
  await stillBox(page.getByRole("region", { name: "ステージ" }))
  // 重いときは、止まって見えたあとに伸びてメニューが閉じることがある（行を押す前にも閉じる）。ダイアログが開くまで、＋を押し直して行を押す
  // （閉じている間に＋を押すので、開いたメニューを閉じはしない。ダイアログが開いたら押し直さない）
  const add = page.getByRole("button", { name: "ページを足す" })
  const row = page.getByRole("menu").getByRole("menuitem", { name: type, exact: true })
  const opened = page.getByRole("dialog", { name: /^新しい/ })
  await expect(async () => {
    if (await opened.isVisible()) return
    if (!(await row.isVisible())) await add.click()
    await row.click({ timeout: 1_000 })
    await expect(opened).toBeVisible({ timeout: 1_000 })
  }).toPass()
  return opened
}

// 見えている「ブック新規作成」を押し、新しいブックのダイアログの名前の入力Form に焦点が来るまで待って、ダイアログを返す
// （焦点が来る前にキーを打つと、打った字は名前に入らない）。
// 下に出た書庫のスクリーンは、ブックスクリーンが縮み終えるのを待ってから滑り込む。待つ間に止まって見えるボタンを押すと、
// 押す間に動き出して外れるので、滑り込み終えてから押す
export async function openNewBookDialog(page: Page) {
  const button = page.getByRole("button", { name: "ブック新規作成" }).locator("visible=true")
  await stillBox(button)
  await button.click()
  const dialog = page.getByRole("dialog", { name: "新しいブック" })
  await expect(dialog.getByLabel("ブックの名前")).toBeFocused()
  return dialog
}

// scope（画面かステージかタブの列）のページタブの＋を押し、メニューでタイプ type（ページのタイプの名前）を選ぶ
export async function addFromTabs(scope: Page | Locator, type = "図面") {
  await scope.locator('[aria-haspopup="menu"][aria-label="ページを足す"]').click()
  // メニューは画面の根（右クリックのメニューの置き場）に出る
  const root = "page" in scope ? scope.page() : scope
  await root.getByRole("menu").getByRole("menuitem", { name: type, exact: true }).click()
}

// ページタブの＋のメニューでタイプ type（ページのタイプの名前）を選び、開いた新しいページのダイアログを Enter で決めて、ページを 1 つ足す
export async function addPage(page: Page, type = "図面") {
  await addFromTabs(page, type)
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog", { name: /^新しい/ })).toBeHidden()
}

// 最初のブックを開き、名前「メモ」の新しいブックを、マークダウンのページ 1 つで作る（マークダウンはいつも可変ページなので、ダイアログで選ばせない）
export async function newMarkdownBook(page: Page) {
  await openFirstBook(page)
  const add = await newBook(page, "メモ", "マークダウン")
  await expect(add.getByText("可変ページ")).toHaveCount(0)
  await add.getByRole("button", { name: "作成" }).click()
}
