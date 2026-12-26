// 試験の頼み: AI が頼んだ試験は、郵便で［開始する］を押すまで始まらず、終わりまで同じ郵便に出る。ペアリングしたホストへ送って届かなければ、
// もう一度始められる。試験会場にはホストの名前を出さず、試験の許しのダイアログで、ペアリングしたホストの試験を、1 回の確かめで許す
import { expect, type Page, test } from "./fixtures"
import { aiPerform, joinParticipant } from "./helpers/ai"
import { mailboxPane } from "./helpers/mail"
import { readyToMail } from "./helpers/mail-hosts"
import { openMailboxRow } from "./helpers/mail-row"
import { storedRecords } from "./helpers/stored"
import { openFirstBook } from "./helpers/url"

const M = (id: string) => `@matomezu/model-trial:${id}`
const PAIRED = "@matomezu/network:paired-host"

async function ask(page: Page, headers: Record<string, string>, args: object) {
  const done = await aiPerform(page, { action: M("trial-request-ask"), args }, headers)
  expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
}
const requestState = async (page: Page) =>
  (await storedRecords<{ state: { kind: string } }>(page.request, M("trial-request")))[0]?.state.kind

test("頼まれた試験は、郵便で開始すると始まり、やめると、点が付かなかったことが郵便に出る", async ({ page }) => {
  await openFirstBook(page)
  await joinParticipant(page, "sub_a")
  const asker = await joinParticipant(page, "sub_b")
  await ask(page, asker.headers, { workroom: "sub_a", reason: "新しいモデルで続けられるか確かめたい" })
  expect(await storedRecords(page.request, M("trial"))).toEqual([])
  await openMailboxRow(page)
  const pane = mailboxPane(page)
  await pane.getByRole("tab", { name: "質問" }).click()
  await pane.getByText("試験の頼み: sub_a のモデル試験").first().click()
  await expect(pane).toContainText("新しいモデルで続けられるか確かめたい")
  await expect(pane).toContainText("OK 待ち")
  await page.screenshot({ path: test.info().outputPath("asked.png") })
  await pane.getByRole("button", { name: "開始する" }).click()
  await expect(pane).toContainText("に始めました")
  await pane.getByRole("button", { name: "試験会場を開く" }).click()
  const venue = page.getByRole("dialog", { name: "試験会場" })
  await expect(venue).toContainText("sub_b の頼みで、あなたが始めました")
  await page.screenshot({ path: test.info().outputPath("venue.png") })
  await venue.getByRole("button", { name: "試験をやめる" }).click()
  await expect(venue.getByRole("button", { name: "開始する" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(pane).toContainText("画面で試験をやめました")
  expect(await requestState(page)).toBe("ended")
  await page.screenshot({ path: test.info().outputPath("ended.png") })
})

test("ペアリングしたホストの試験は、郵便で開始すると送り、届かなければもう一度始められる", async ({ page }) => {
  await readyToMail(page)
  const asker = await joinParticipant(page, "sub_b")
  await ask(page, asker.headers, { workroom: "m0900_codex", host: "taro@desk A1C9", reason: "mac で確かめたい" })
  await openMailboxRow(page)
  const pane = mailboxPane(page)
  await pane.getByRole("tab", { name: "質問" }).click()
  await pane.getByText("m0900_codex のモデル試験").first().click()
  const start = pane.getByRole("button", { name: "開始する" })
  await expect(start).toBeEnabled()
  await page.screenshot({ path: test.info().outputPath("asked-on-host.png") })
  await start.click()
  await expect(pane).toContainText("そのホストにつながらないか、答えがありませんでした", { timeout: 20_000 })
  await expect(pane.getByRole("button", { name: "もう一度" })).toBeEnabled()
  await page.screenshot({ path: test.info().outputPath("not-started.png") })
  await pane.getByPlaceholder("断る理由").fill("あとで")
  await pane.getByRole("button", { name: "断る", exact: true }).click()
  await expect(pane).toContainText("断りました")

  // 試験の許し: プラグインメッセージの許可がまだなら、同じ確かめで一緒に入る
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  await page.getByRole("dialog", { name: "matomezu ヘルプセンター" }).getByRole("button", { name: "試験会場" }).click()
  const venue = page.getByRole("dialog", { name: "試験会場" })
  await expect(venue).toContainText("ペアリングしたホストからの試験")
  await expect(venue).toContainText("許していません")
  await expect(venue).not.toContainText("taro")
  await page.screenshot({ path: test.info().outputPath("venue-not-allowed.png") })
  await venue.getByRole("button", { name: "試験の許し…" }).click()
  const allows = page.getByRole("dialog", { name: "試験の許し" })
  await expect(allows).toContainText("taro@desk")
  await page.screenshot({ path: test.info().outputPath("allows.png") })
  await allows.getByRole("button", { name: "許す…" }).click()
  const confirm = page.getByRole("dialog", { name: "試験を始められるようにしますか" })
  await expect(confirm).toContainText("そのホストから届くプラグインの物の全部に効きます")
  await page.screenshot({ path: test.info().outputPath("allow.png") })
  await confirm.getByRole("button", { name: "許す" }).click()
  await expect(allows).toContainText("許しています")
  await page.screenshot({ path: test.info().outputPath("allows-allowed.png") })
  await allows.getByRole("button", { name: "閉じる" }).click()
  await expect(venue).toContainText("許しているホスト: 1")
  await expect(venue).not.toContainText("taro")
  await page.screenshot({ path: test.info().outputPath("venue-allowed.png") })
  expect(await storedRecords(page.request, PAIRED)).toMatchObject([{ receiverPayloads: "accepted" }])
  await venue.getByRole("button", { name: "試験の許し…" }).click()
  await allows.getByRole("button", { name: "許すのをやめる" }).click()
  await expect(allows).toContainText("許していません")
})
