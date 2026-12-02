// 人への郵便: 郵便箱の画面の［書く］と、参加者リストのほかのホストの行の封筒とペンのボタンで、書くダイアログを開く（後者は送り先を選んで開く）。
// 題と画像（ファイルから選ぶ）を入れて［送る］と、送信箱にレターが「送った」で並ぶ（題が空なら「無題」。画像だけでも送れる）。届かなければ（ここでは相手の常駐が無い）理由を添えて「下書き」に戻り、
// ［直して送る］で同じ中身の書くダイアログが開く。届いた人の郵便は、送り手のアバターと名前・画像の並びを見せ、［返信］で送り手のホストを選んだ書くダイアログを開き、
// 画像を「画像」のフォルダに保存できる。郵便箱を狭くしても、タブと［書く］の文字は縦に割れない。ペアリングしたホストどうしで届く事は Go のテスト（internal/server/peer_letter_test.go）が確かめる
import { BOOK_SCREEN_URL, expect, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { openSettings, settingsDialog } from "./helpers/settings"
import { pickFromMenu } from "./helpers/stage-menu"
import { CONTROL_CENTER_URL } from "./helpers/url"

const HOST = "a1c9".repeat(16)
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGNQaFiAFTEMpAQAfZU8AWKo3u8AAAAASUVORK5CYII=",
  "base64",
)

const mailboxPane = (page: Page) => page.getByRole("region", { name: "郵便箱" }).locator("visible=true")

// ユーザー名を決めてホストとつなぐを入にし、相手の常駐の居ないペアリングしたホスト taro を足す
async function ready(page: Page) {
  await page.goto(CONTROL_CENTER_URL)
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "全体" }).click()
  await dialog.getByRole("button", { name: "変える" }).click()
  const naming = page.getByRole("dialog", { name: "ユーザー名とアバター" })
  await naming.getByLabel("ユーザー名").fill("alice")
  await naming.getByRole("button", { name: "確定" }).click()
  await expect(naming).toBeHidden()
  await dialog.getByRole("tab", { name: "ネットワーク" }).click()
  await dialog.getByRole("switch", { name: "ホストとつなぐ" }).click()
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/network:paired-host-add",
          args: { hostId: HOST, name: "desk", userName: "taro", addr: "127.0.0.1:1" },
          lang: "ja",
        },
      ],
    },
  })
  await expect(page.getByRole("button", { name: "taro へ郵便を書く" })).toBeVisible()
}

test("［書く］で送り先・題・画像を入れて送ると、送信箱にレターが並ぶ。届かなければ理由を添えて下書きに戻り、［直して送る］で同じ中身を開く", {
  tag: "@net",
}, async ({ page }) => {
  await ready(page)
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await mailboxPane(page).getByRole("button", { name: "書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  const send = dialog.getByRole("button", { name: "送る" })
  // 送り先と中身（題・本文・画像のどれか）が無いうちは送れない
  await expect(send).toBeDisabled()
  await dialog.getByRole("radio", { name: /taro/ }).check({ force: true })
  await dialog.getByLabel("題").fill("画面が崩れる")
  await dialog.getByLabel("本文").fill("見てください")
  const chooser = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "＋ 画像を足す" }).click()
  await (await chooser).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PNG })
  await expect(dialog.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await page.screenshot({ path: "e2e/.results/mail-people-write.png" })
  await send.click()
  await expect(dialog).toBeHidden()

  await mailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
  const row = mailboxPane(page).getByRole("listitem").filter({ hasText: "画面が崩れる" })
  await expect(row).toContainText("taro へ")
  // 相手の常駐が居ないので、届かずに下書きに戻る
  await expect(row).toContainText("下書き", { timeout: 20000 })
  await row.getByRole("button").click()
  const reader = mailboxPane(page).locator("article")
  await expect(reader).toContainText("届きませんでした")
  await expect(reader.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await page.screenshot({ path: "e2e/.results/mail-people-outbox.png" })
  await reader.getByRole("button", { name: "直して送る" }).click()
  const again = page.getByRole("dialog", { name: "下書きを送る" })
  await expect(again.getByLabel("題")).toHaveValue("画面が崩れる")
  await expect(again.getByRole("radio", { name: /taro/ })).toBeChecked()
  await expect(again.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
})

test("題も本文も無く画像だけでも送れて、題は「無題」になる", { tag: "@net" }, async ({ page }) => {
  await ready(page)
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await mailboxPane(page).getByRole("button", { name: "書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  const send = dialog.getByRole("button", { name: "送る" })
  await dialog.getByRole("radio", { name: /taro/ }).check({ force: true })
  await expect(send).toBeDisabled()
  const chooser = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "＋ 画像を足す" }).click()
  await (await chooser).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PNG })
  await expect(dialog.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await send.click()
  await expect(dialog).toBeHidden()
  await mailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
  const row = mailboxPane(page).getByRole("listitem").filter({ hasText: "taro へ" })
  await expect(row).toContainText("無題")
})

test("郵便箱を狭くしても、タブと［書く］の文字は 1 行のまま（縦に割れず、切れない）", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 700 })
  await page.goto(BOOK_SCREEN_URL)
  await pickFromMenu(page, "郵便箱")
  const pane = mailboxPane(page)
  const inbox = pane.getByRole("region", { name: "受信トレイ" })
  await expect(inbox.getByRole("tab", { name: "送信箱" })).toBeVisible()
  // 受信トレイの幅に収まり、どの文字も箱の中で 1 行（縦に割れると中身が箱より高くなる）
  const fits = await inbox.evaluate(el => {
    const right = el.getBoundingClientRect().right
    return [...el.querySelectorAll<HTMLElement>("[role=tab], button")]
      .filter(b => b.textContent?.trim())
      .filter(b => b.getBoundingClientRect().right > right + 1 || b.scrollHeight > b.clientHeight + 1)
      .map(b => b.textContent)
  })
  expect(fits).toEqual([])
  await pane.screenshot({ path: "e2e/.results/mail-narrow.png" })
})

test("書くダイアログを［キャンセル］で閉じると、書いた物は送信箱に下書きで残る（送り先と題が無くてもよい）。開き直して変えずに閉じても増えない", {
  tag: "@net",
}, async ({ page }) => {
  await ready(page)
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await mailboxPane(page).getByRole("button", { name: "書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  await dialog.getByLabel("本文").fill("あとで書く")
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await expect(dialog).toBeHidden()
  await mailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
  const rows = mailboxPane(page).getByRole("listitem")
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText("送り先なし")
  await expect(rows.first()).toContainText("（題なし）")
  await expect(rows.first()).toContainText("下書き")
  await rows.first().getByRole("button").click()
  await mailboxPane(page).locator("article").getByRole("button", { name: "直して送る" }).click()
  const again = page.getByRole("dialog", { name: "下書きを送る" })
  await expect(again.getByLabel("本文")).toHaveValue("あとで書く")
  await page.keyboard.press("Escape")
  await expect(again).toBeHidden()
  await expect(rows).toHaveCount(1)
})

test("参加者リストのほかのホストの行の封筒とペンのボタンで、そのホストを送り先に選んだ書くダイアログが開く", {
  tag: "@net",
}, async ({ page }) => {
  await ready(page)
  await page.getByRole("button", { name: "taro へ郵便を書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  await expect(dialog.getByRole("radio", { name: /taro/ })).toBeChecked()
})

test("ペアリングしたホストの利用者から届いた郵便は、人のタブに送り手のアバターと名前で並ぶ。画像を並べ、［返信］で送り手を選んだ書くダイアログを開き、画像を郵便の題で「画像」のフォルダに保存する", {
  tag: "@net",
}, async ({ page }) => {
  await ready(page)
  const put = await page.request.post("/api/assets", {
    headers: { "Content-Type": "application/octet-stream" },
    data: PNG,
  })
  const { asset } = (await put.json()) as { asset: string }
  // taro のホストから届いたことにする（画像はもう置き場にあるので、取りに行かない）
  const got = await page.request.post("/api/received-for-test", {
    data: {
      id: "e1",
      from: { host: HOST, workroom: "" },
      to: { host: "", workroom: "" },
      text: "",
      sentAt: new Date().toISOString(),
      sender: "user",
      plugin: "@matomezu/base",
      receiver: { receiver: "@matomezu/base:mail-receive" },
      args: { title: "報告 v1.2", body: "見てください", images: [asset] },
      assets: [asset],
    },
  })
  expect(await got.json()).toMatchObject({ ok: true })
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await mailboxPane(page).getByRole("tab", { name: "人" }).click()
  const row = mailboxPane(page).getByRole("listitem").filter({ hasText: "報告 v1.2" })
  await expect(row).toContainText("taro")
  await row.getByRole("button").click()
  const reader = mailboxPane(page).locator("article")
  await expect(reader).toContainText("taro")
  await expect(reader.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await page.screenshot({ path: "e2e/.results/mail-people-received.png" })

  await reader.getByRole("button", { name: "画像を「画像」のフォルダに保存" }).click()
  await expect(page.getByText("1 枚を「画像」のフォルダに保存しました")).toBeVisible()
  await reader.getByRole("button", { name: "画像を「画像」のフォルダに保存" }).click()
  await expect(page.getByText("画像はもう保存してあります")).toBeVisible()

  await reader.getByRole("button", { name: "返信" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  await expect(dialog.getByRole("radio", { name: /taro/ })).toBeChecked()

  await dialog.getByRole("button", { name: "キャンセル" }).click()

  // 名前は郵便の題のまま（「.」から後ろを落とさない）
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "画像", exact: true }).dblclick()
  await expect(page.getByRole("list", { name: "画像 の中身" }).getByRole("button")).toHaveText(["報告 v1.2"])
})
