// 人への郵便: 郵便箱の画面の［書く］と、参加者リストのほかのホストの行の封筒とペンのボタンで、書くダイアログを開く（後者は送り先を選んで開く）。
// 題と画像（ファイルから選ぶ）を入れて［送る］と、送信箱にレターが「送った」で並ぶ（題が空なら「無題」。画像だけでも送れる）。届かなければ（ここでは相手の常駐が無い）理由を添えて「下書き」に戻り、
// ［直して送る］で同じ中身の書くダイアログが開く。答えが返らず届いたか分からなければ、［もう一度送る］で同じ中身のまま送り直せる。届いた人の郵便は、送り手のアバターと名前・画像の並びを見せ、［返信］で送り手のホストを選んだ書くダイアログを開き、
// 画像を「画像」のフォルダに保存できる。郵便箱を狭くしても、タブと［書く］の文字は縦に割れない。ペアリングしたホストどうしで届く事は Go のテスト（internal/server/peer_letter_test.go）が確かめる
import { type AddressInfo, createServer } from "node:net"
import { expect, type Page, test } from "./fixtures"
import { userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { visibleMailboxPane } from "./helpers/mail"
import { readyToMail, TARO_HOST } from "./helpers/mail-hosts"
import { openMailboxRow } from "./helpers/mail-row"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered, showStoryMap } from "./helpers/taskboard"
import { openFirstBook } from "./helpers/url"

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGNQaFiAFTEMpAQAfZU8AWKo3u8AAAAASUVORK5CYII=",
  "base64",
)

test("［書く］で送り先・題・画像を入れて送ると、送信箱にレターが並ぶ。届かなければ理由を添えて下書きに戻り、［直して送る］で同じ中身を開く", async ({
  page,
}) => {
  await readyToMail(page)
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await visibleMailboxPane(page).getByRole("button", { name: "書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  const send = dialog.getByRole("button", { name: "送る" })
  // 送り先と中身（題・本文・画像のどれか）が無いうちは送れない
  await expect(send).toBeDisabled()
  await dialog.getByRole("radio", { name: /taro/ }).check({ force: true })
  await dialog.getByLabel("題").fill("画面が崩れる")
  await dialog.getByLabel("本文").fill("見てください")
  const chooser = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "添付＋" }).click()
  await page.getByRole("menuitem", { name: "画像ファイル…" }).click()
  await (await chooser).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PNG })
  await expect(dialog.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await page.screenshot({ path: "e2e/.results/mail-people-write.png" })
  await send.click()
  await expect(dialog).toBeHidden()

  await visibleMailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
  const row = visibleMailboxPane(page).getByRole("listitem").filter({ hasText: "画面が崩れる" })
  await expect(row).toContainText("taro へ")
  // 相手の常駐が居ないので、届かずに下書きに戻る
  await expect(row).toContainText("下書き", { timeout: 20000 })
  await row.getByRole("button").click()
  const reader = visibleMailboxPane(page).locator("article")
  await expect(reader).toContainText("届きませんでした")
  await expect(reader.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await page.screenshot({ path: "e2e/.results/mail-people-outbox.png" })
  await reader.getByRole("button", { name: "直して送る" }).click()
  const again = page.getByRole("dialog", { name: "下書きを送る" })
  await expect(again.getByLabel("題")).toHaveValue("画面が崩れる")
  await expect(again.getByRole("radio", { name: /taro/ })).toBeChecked()
  await expect(again.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
})

test("相手から答えが返らず届いたか分からないレターは、［もう一度送る］で、書くダイアログを開かずに同じ中身のまま送り直せる", async ({
  page,
}) => {
  // つながるが、答えずに切る相手
  let asked = 0
  const silent = createServer(socket => {
    asked++
    socket.destroy()
  })
  await new Promise<void>(done => silent.listen(0, "127.0.0.1", done))
  try {
    await readyToMail(page, `127.0.0.1:${(silent.address() as AddressInfo).port}`)
    await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
    await visibleMailboxPane(page).getByRole("button", { name: "書く" }).click()
    const dialog = page.getByRole("dialog", { name: "郵便を書く" })
    await dialog.getByRole("radio", { name: /taro/ }).check({ force: true })
    await dialog.getByLabel("題").fill("画面が崩れる")
    await dialog.getByLabel("本文").fill("見てください")
    await dialog.getByRole("button", { name: "送る" }).click()
    await expect(dialog).toBeHidden()

    await visibleMailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
    const row = visibleMailboxPane(page).getByRole("listitem").filter({ hasText: "画面が崩れる" })
    await expect(row).toContainText("下書き", { timeout: 20000 })
    await row.getByRole("button").click()
    const reader = visibleMailboxPane(page).locator("article")
    await expect(reader).toContainText("届いたか分かりません")
    await expect(reader).toContainText("相手から答えが返りませんでした")
    await expect(reader.getByRole("button", { name: "直して送る" })).toBeEnabled()
    await page.screenshot({ path: "e2e/.results/mail-people-unanswered.png" })

    const letters = () =>
      storedRecords<{ unanswered?: string; writtenAt: string }>(page.request, "@matomezu/base:outbox-letter")
    const [before] = await letters()
    const askedBefore = asked
    await reader.getByRole("button", { name: "もう一度送る" }).click()
    // 送り直しても、この相手はまた答えない。同じ封筒の id のまま下書きに戻る
    await expect.poll(() => asked).toBeGreaterThan(askedBefore)
    await expect(reader).toContainText("届いたか分かりません", { timeout: 20000 })
    await expect(page.getByRole("dialog", { name: "下書きを送る" })).toBeHidden()
    const after = await letters()
    expect(after).toHaveLength(1)
    expect(after[0]?.unanswered).toBe(before?.unanswered)
    expect(after[0]?.writtenAt).not.toBe(before?.writtenAt)
  } finally {
    silent.close()
  }
})

test("題も本文も無く画像だけでも送れて、題は「無題」になる", async ({ page }) => {
  await readyToMail(page)
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await visibleMailboxPane(page).getByRole("button", { name: "書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  const send = dialog.getByRole("button", { name: "送る" })
  await dialog.getByRole("radio", { name: /taro/ }).check({ force: true })
  await expect(send).toBeDisabled()
  const chooser = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "添付＋" }).click()
  await page.getByRole("menuitem", { name: "画像ファイル…" }).click()
  await (await chooser).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PNG })
  await expect(dialog.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
  await send.click()
  await expect(dialog).toBeHidden()
  await visibleMailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
  const row = visibleMailboxPane(page).getByRole("listitem").filter({ hasText: "taro へ" })
  await expect(row).toContainText("無題")
})

test("郵便箱を狭くしても、タブと［書く］の文字は 1 行のまま（縦に割れず、切れない）", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 700 })
  await openFirstBook(page)
  await openMailboxRow(page)
  const pane = visibleMailboxPane(page)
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

test("書くダイアログを［キャンセル］で閉じると、書いた物は送信箱に下書きで残る（送り先と題が無くてもよい）。開き直して変えずに閉じても増えない", async ({
  page,
}) => {
  await readyToMail(page)
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  await visibleMailboxPane(page).getByRole("button", { name: "書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  await dialog.getByLabel("本文").fill("あとで書く")
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await expect(dialog).toBeHidden()
  await visibleMailboxPane(page).getByRole("tab", { name: "送信箱" }).click()
  const rows = visibleMailboxPane(page).getByRole("listitem")
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText("送り先なし")
  await expect(rows.first()).toContainText("（題なし）")
  await expect(rows.first()).toContainText("下書き")
  await rows.first().getByRole("button").click()
  await visibleMailboxPane(page).locator("article").getByRole("button", { name: "直して送る" }).click()
  const again = page.getByRole("dialog", { name: "下書きを送る" })
  await expect(again.getByLabel("本文")).toHaveValue("あとで書く")
  await page.keyboard.press("Escape")
  await expect(again).toBeHidden()
  await expect(rows).toHaveCount(1)
})

test("参加者リストのほかのホストの行の封筒とペンのボタンで、そのホストを送り先に選んだ書くダイアログが開く", async ({
  page,
}) => {
  await readyToMail(page)
  await page.getByRole("button", { name: "taro へ郵便を書く" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  await expect(dialog.getByRole("radio", { name: /taro/ })).toBeChecked()
})

test("ペアリングしたホストの利用者から届いた郵便は、人のタブに送り手のアバターと名前で並ぶ。画像を並べ、［返信］で送り手を選んだ書くダイアログを開き、画像を郵便の題で「画像」のフォルダに保存する", async ({
  page,
}) => {
  await readyToMail(page)
  const put = await page.request.post("/api/assets", {
    headers: { "Content-Type": "application/octet-stream" },
    data: PNG,
  })
  const { asset } = (await put.json()) as { asset: string }
  // taro のホストから届いたことにする（画像はもう置き場にあるので、取りに行かない）
  const got = await page.request.post("/api/received-for-test", {
    data: {
      id: "e1",
      from: { host: TARO_HOST, workroom: "" },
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
  await visibleMailboxPane(page).getByRole("tab", { name: "人" }).click()
  const row = visibleMailboxPane(page).getByRole("listitem").filter({ hasText: "報告 v1.2" })
  await expect(row).toContainText("taro")
  await row.getByRole("button").click()
  const reader = visibleMailboxPane(page).locator("article")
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

test("ワークフローを複数の相手に送り、届かなければ相手ごとに知らせる", async ({ page }) => {
  await readyToMail(page)
  await userPerform(
    page,
    "@matomezu/network:paired-host-add",
    { hostId: "b2d8".repeat(16), name: "desk2", userName: "hana", addr: "127.0.0.1:2" },
    undefined,
    { lang: "ja" },
  )
  await addProject(page)
  const project = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!.id
  const board = page.locator(`[data-board="${project}"]`)
  await showStoryMap(board)
  await boardEntered(board)
  await board.getByRole("button", { name: "ワークフロー", exact: true }).click()
  await page.getByRole("button", { name: "設定を書き出す", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "設定を書き出す" })
  await dialog.getByRole("radio", { name: "郵便" }).check()
  const send = dialog.getByRole("button", { name: "送る", exact: true })
  await expect(send).toBeDisabled()
  await dialog.getByRole("checkbox", { name: "taro" }).check()
  await dialog.getByRole("checkbox", { name: "hana" }).check()
  await send.click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(
      async () =>
        (await storedRecords<{ mail: string }>(page.request, "@matomezu/base:mail")).filter(
          m => m.mail === "@matomezu/workflow:failure",
        ).length,
    )
    .toBe(2)
})

test("ワークフローの郵便から取り込み先を選び、比較後にだけ反映する", async ({ page }) => {
  await readyToMail(page)
  await addProject(page)
  const file = {
    version: 1,
    scope: "project",
    scenes: [
      "receive",
      "ask",
      "answer",
      "branch",
      "build",
      "review",
      "deliver",
      "mergePR",
      "complete",
      "stall",
      "refresh",
    ],
    settings: { off: [], prompts: [{ scene: "build", text: "作業後に報告してください" }] },
  }
  const pane = await receiveWorkflow(page, file, "プロジェクトのワークフロー設定")
  const compare = pane.getByRole("button", { name: "比較する" })
  await expect(compare).toBeDisabled()
  await pane.getByRole("combobox", { name: "取り込み先のプロジェクトを選ぶ" }).selectOption({ label: "P" })
  await compare.click()
  const dialog = page.getByRole("dialog", { name: "設定を取り込む" })
  await expect(dialog).toContainText("郵便 · taro")
  await expect(dialog).toContainText("作業後に報告してください")
  const stored = () => storedRecords(page.request, "@matomezu/workflow:workflow")
  expect(await stored()).toMatchObject([{ review: "both", prompts: [] }])
  await dialog.getByRole("button", { name: "取り込む", exact: true }).click()
  await expect.poll(stored).toMatchObject([{ source: { sender: "taro" }, prompts: file.settings.prompts }])
})

test("共通のワークフローは直接比較し、郵便が消えたら取り込めない", async ({ page }) => {
  await readyToMail(page)
  const file = {
    version: 1,
    scope: "common",
    scenes: ["join", "admin", "note", "message"],
    settings: { off: ["join"], prompts: [] },
  }
  const pane = await receiveWorkflow(page, file, "全プロジェクト共通のワークフロー設定")
  await expect(pane.getByRole("combobox", { name: "取り込み先のプロジェクトを選ぶ" })).toHaveCount(0)
  await pane.getByRole("button", { name: "比較する" }).click()
  const apply = page
    .getByRole("dialog", { name: "設定を取り込む" })
    .getByRole("button", { name: "取り込む", exact: true })
  await expect(apply).toBeEnabled()
  const mail = (await storedRecords<{ id: string; mail: string }>(page.request, "@matomezu/base:mail")).find(
    m => m.mail === "@matomezu/workflow:workflow-mail",
  )!
  expect(await userPerform(page, "@matomezu/base:mail-remove", {}, { record: mail.id })).toMatchObject({ ok: true })
  await expect(apply).toBeHidden()
  expect(await storedRecords(page.request, "@matomezu/workflow:workflow")).toHaveLength(0)
})

async function receiveWorkflow(page: Page, file: object, title: string) {
  const got = await page.request.post("/api/received-for-test", {
    data: {
      id: crypto.randomUUID(),
      from: { host: TARO_HOST, workroom: "" },
      to: { host: "", workroom: "" },
      text: "",
      sentAt: new Date().toISOString(),
      sender: "user",
      plugin: "@matomezu/workflow",
      receiver: { receiver: "@matomezu/workflow:workflow-receive" },
      args: { file },
    },
  })
  expect(await got.json()).toMatchObject({ ok: true })
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  const pane = visibleMailboxPane(page)
  await pane.getByRole("tab", { name: "人" }).click()
  await pane.getByRole("listitem").filter({ hasText: title }).getByRole("button").click()
  return pane
}
