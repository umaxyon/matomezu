import { expect, joinedAiAuth, type Locator, type Page } from "../fixtures"

export const panel = (page: Page) => page.getByRole("complementary", { name: "右サイドパネル" })

// 右クリックの「AIに伝える」で出る、新しく書く伝言のスタンド
export const tellStand = (page: Page) => page.getByRole("group", { name: "AIに伝える", exact: true })

// 付けた伝言を開いたスタンド（吹き出しのスタンドも名前は「伝言」なので、テキストForm のある物）
export const noteStand = (page: Page) =>
  page.getByRole("group", { name: "伝言", exact: true }).filter({ has: page.getByRole("textbox") })

// スタンドの文のテキストForm
export const noteText = (stand: Locator) => stand.getByRole("textbox", { name: "伝言", exact: true })

// 物 target を右クリックして「AIに伝える」を選び、スタンドを開く（参加中の AI がいなければ、テストの用意の口で 1 人参加させてから）
export async function openTell(page: Page, target: Locator) {
  await joinedAiAuth()
  await target.click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "AIに伝える" }).click()
  await expect(tellStand(page)).toBeVisible()
}

// スタンドの送り先の並びで、ワークルームの名前 name の行を押す
export async function chooseRecipient(page: Page, name: string) {
  const recipients = tellStand(page).getByRole("group", { name: "送り先", exact: true })
  await recipients.getByText(name, { exact: true }).click()
  await expect(recipients.getByRole("radio", { name })).toBeChecked()
}

// 物 target のスタンドで文 text を書き、「伝言」で付ける（付けるとスタンドは閉じる）。to を渡せば、その名前の送り先を選んでから
export async function writeNote(page: Page, target: Locator, text: string, to?: string) {
  await openTell(page, target)
  if (to) await chooseRecipient(page, to)
  await noteText(tellStand(page)).fill(text)
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
}

// 物 target のスタンドで「示す」を押してマークを付ける（付けるとスタンドは閉じる）。to を渡せば、その名前の送り先を選んでから
export async function pointOut(page: Page, target: Locator, to?: string) {
  await openTell(page, target)
  if (to) await chooseRecipient(page, to)
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
}
