import { expect, joinedAiAuth, type Locator, type Page } from "../fixtures"
import { switchTool, toolNow } from "./tool-picker"

// 鳥ツールで物を押すと出る、新しく書く伝言のスタンド
export const tellStand = (page: Page) => page.getByRole("group", { name: "AIに伝える", exact: true })

// 付けた伝言を開いたスタンド（吹き出しのスタンドも名前は「伝言」なので、テキストForm のある物）
export const noteStand = (page: Page) =>
  page.getByRole("group", { name: "伝言", exact: true }).filter({ has: page.getByRole("textbox") })

// スタンドの文のテキストForm
export const noteText = (stand: Locator) => stand.getByRole("textbox", { name: "伝言", exact: true })

// 鳥ツールにして物 target を押し、スタンドを開く（参加中の AI がいなければ、テストの用意の口で 1 人参加させてから）。道具は鳥のまま。
// 前の道具を返す（戻すときに switchTool に渡す）
export async function openTell(page: Page, target: Locator): Promise<string> {
  await joinedAiAuth()
  const was = await toolNow(page)
  expect(was).not.toBeNull() // 道具の輪の無いページでは開けない
  if (was === null) return BIRD
  await switchTool(page, BIRD)
  await target.click()
  await expect(tellStand(page)).toBeVisible()
  return was
}

const BIRD = "@matomezu/base:bird"

// スタンドのタブ「個別指示」を押す（管理者がいると、スタンドは「管理者経由」で開く）
export async function directTab(page: Page) {
  const tab = tellStand(page).getByRole("tab", { name: "個別指示", exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute("aria-selected", "true")
}

// スタンドの「個別指示」のタブの送り先の並びで、ワークルームの名前 name の行を押す
export async function chooseRecipient(page: Page, name: string) {
  await directTab(page)
  const recipients = tellStand(page).getByRole("group", { name: "送り先", exact: true })
  // 行の名前には（管理者）（空室）などが添わる
  const shown = new RegExp(`^${name}(（.+）)*$`)
  await recipients.getByText(shown).click()
  await expect(recipients.getByRole("radio", { name: shown })).toBeChecked()
}

// スタンド stand の「読んだら消す」のチェックボックス
export const removeOnRead = (stand: Locator) => stand.getByRole("checkbox", { name: "読んだら消す", exact: true })

// 物 target のスタンドで文 text を書き、「伝言」で付ける（付けるとスタンドは閉じ、道具を前の物に戻す）。to を渡せば、その名前の送り先を選んでから。
// kept なら「読んだら消す」を外して付ける（AI が読んだあとも残る）
export async function writeNote(page: Page, target: Locator, text: string, to?: string, kept = false) {
  const was = await openTell(page, target)
  if (to) await chooseRecipient(page, to)
  await noteText(tellStand(page)).fill(text)
  if (kept) await removeOnRead(tellStand(page)).uncheck()
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await switchTool(page, was)
}

// 物 target のスタンドで「示す」を押してマークを付ける（付けるとスタンドは閉じ、道具を前の物に戻す）。to を渡せば、その名前の送り先を選んでから
export async function pointOut(page: Page, target: Locator, to?: string) {
  const was = await openTell(page, target)
  if (to) await chooseRecipient(page, to)
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await switchTool(page, was)
}

// 8×6 の PNG（貼り付けに使う）
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGNQaFiAFTEMpAQAfZU8AWKo3u8AAAAASUVORK5CYII="

export async function pasteNoteImage(stand: Locator) {
  await noteText(stand).evaluate(async (el, png) => {
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], "shot.png", { type: "image/png" }))
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, PNG)
  await expect(stand.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
}
