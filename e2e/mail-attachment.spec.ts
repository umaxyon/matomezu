// 郵便添付: 書庫の行の［郵便で送る…］で、物を添えた書くダイアログが開き、札に一緒に送る物が並ぶ。送ると送信箱のレターに札が残る
// 届いた手紙の札の［書庫に置く］で、写しが今日の日付のフォルダに入り、［開く］に変わる。写しをゴミ箱に入れると、また置ける
import { expect, type Page, test } from "./fixtures"
import { userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { visibleMailboxPane } from "./helpers/mail"
import { readyToMail, TARO_HOST } from "./helpers/mail-hosts"
import { stillBox } from "./helpers/motion"

// グラフ（表のページを使う）のある図面を 1 枚作り、その id を返す
async function chartPage(page: Page): Promise<string> {
  const made = (await userPerform(
    page,
    "@matomezu/base:example-copy",
    {
      example: "@matomezu/drawing:compare-options",
    },
    undefined,
    { lang: "ja" },
  )) as unknown as { ok: boolean; result: { page: string } }
  expect(made.ok).toBe(true)
  return made.result.page
}

test("書庫の行の［郵便で送る…］で札を添えて送ると、送信箱のレターに札が残る", async ({ page }) => {
  await readyToMail(page)
  await chartPage(page)
  await openLibraryScreen(page)
  const contents = page.getByRole("list", { name: / の中身$/ })
  await contents.getByRole("button", { name: "ドキュメント", exact: true }).dblclick()
  await contents.getByRole("button", { name: /^\d{4}-\d{2}-\d{2}$/ }).dblclick()
  await contents.getByRole("button", { name: "案を比べて選ぶ", exact: true }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "郵便で送る…" }).click()
  const dialog = page.getByRole("dialog", { name: "郵便を書く" })
  const card = dialog.getByRole("region", { name: "郵便添付" })
  await expect(card).toContainText("案を比べて選ぶ")
  await expect(card).toContainText("一緒に送る:")
  await expect(card).toContainText("「案の評価」")
  await dialog.getByRole("radio", { name: /taro/ }).check({ force: true })
  await page.screenshot({ path: "e2e/.results/mail-attachment-write.png" })
  await dialog.getByRole("button", { name: "送る", exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  const pane = visibleMailboxPane(page)
  await pane.getByRole("tab", { name: "送信箱" }).click()
  await pane.getByRole("listitem").filter({ hasText: "案を比べて選ぶ" }).getByRole("button").click()
  await expect(pane.locator("article").getByRole("region", { name: "郵便添付" })).toContainText("案を比べて選ぶ")
})

test("一緒に送る物が多いと 5 件まで名前を出し、「ほか N 件」を押すと全部見える", async ({ page }) => {
  await readyToMail(page)
  await chartPage(page)
  // まとめた答えの一緒に送る物だけを増やす
  await page.route("**/api/carry-files", async route => {
    const response = await route.fetch()
    const packed = (await response.json()) as { attachment: object }
    const together = Array.from({ length: 8 }, (_, i) => ({ type: "@matomezu/data:dataset", title: `表 ${i + 1}` }))
    await route.fulfill({ response, json: { ...packed, attachment: { ...packed.attachment, together } } })
  })
  await openLibraryScreen(page)
  const contents = page.getByRole("list", { name: / の中身$/ })
  await contents.getByRole("button", { name: "ドキュメント", exact: true }).dblclick()
  await contents.getByRole("button", { name: /^\d{4}-\d{2}-\d{2}$/ }).dblclick()
  await contents.getByRole("button", { name: "案を比べて選ぶ", exact: true }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "郵便で送る…" }).click()
  const card = page.getByRole("dialog", { name: "郵便を書く" }).getByRole("region", { name: "郵便添付" })
  await expect(card).toContainText("「表 5」")
  await expect(card).not.toContainText("「表 6」")
  await page.screenshot({ path: "e2e/.results/mail-attachment-more.png" })
  await card.getByRole("button", { name: "ほか 3 件" }).click()
  await expect(card).toContainText("「表 8」")
  await expect(card.getByRole("button", { name: /ほか/ })).toHaveCount(0)
  await page.screenshot({ path: "e2e/.results/mail-attachment-all.png" })
})

test("書くダイアログの［添付＋］の「書庫の物…」で、書庫で選んだ物が書きかけの郵便に付く。取消しても書いた物は残る", async ({
  page,
}) => {
  await readyToMail(page)
  await chartPage(page)
  await page.getByRole("button", { name: "taro へ郵便を書く" }).first().click()
  const dialog = page.getByRole("dialog", { name: /郵便を書く|下書きを送る/ })
  await dialog.getByRole("textbox", { name: "題" }).fill("見てほしい図")
  await dialog.getByRole("button", { name: "添付＋" }).click()
  await page.screenshot({ path: "e2e/.results/mail-attachment-menu.png" })
  await page.getByRole("menuitem", { name: "書庫の物…" }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("status").filter({ hasText: "添える物を選ぶ" })).toBeVisible()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }))
  await page.screenshot({ path: "e2e/.results/mail-attachment-choose.png" })
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await expect(dialog.getByRole("textbox", { name: "題" })).toHaveValue("見てほしい図")
  await expect(page.getByRole("navigation", { name: "フォルダ" })).toHaveCount(0) // 閉じ終わるまで

  await dialog.getByRole("button", { name: "添付＋" }).click()
  await page.getByRole("menuitem", { name: "書庫の物…" }).click()
  const contents = page.getByRole("list", { name: / の中身$/ })
  await contents.getByRole("button", { name: "ドキュメント", exact: true }).dblclick()
  await contents.getByRole("button", { name: /^\d{4}-\d{2}-\d{2}$/ }).dblclick()
  await contents.getByRole("button", { name: "案を比べて選ぶ", exact: true }).click()
  await expect(page.getByRole("menuitem", { name: "添える", exact: true })).toBeVisible()
  await page.screenshot({ path: "e2e/.results/mail-attachment-pick.png" })
  await page.getByRole("menuitem", { name: "添える", exact: true }).click()
  await expect(dialog.getByRole("region", { name: "郵便添付" })).toContainText("案を比べて選ぶ")
  await expect(dialog.getByRole("textbox", { name: "題" })).toHaveValue("見てほしい図")
  await page.screenshot({ path: "e2e/.results/mail-attachment-chosen.png" })
})

test("届いた手紙の［書庫に置く］で写しが入り、［開く］で開ける。写しをゴミ箱に入れると、また置ける", async ({
  page,
}) => {
  await readyToMail(page)
  const drawing = await chartPage(page)
  const packed = (await (await page.request.post("/api/carry-files", { data: { entry: drawing } })).json()) as {
    attachment: { file: string }
  }
  await receiveLetter(page, { title: "比べた図", attachment: packed.attachment })
  await receiveLetter(page, {
    title: "盤",
    attachment: { ...packed.attachment, uses: { "othello:board": 1 }, pluginTitles: { othello: "オセロ" } },
  })
  await page.getByRole("button", { name: "郵便箱", exact: true }).filter({ visible: true }).first().click()
  const pane = visibleMailboxPane(page)
  await pane.getByRole("tab", { name: "人" }).click()
  const card = pane.locator("article").getByRole("region", { name: "郵便添付" })
  await pane.getByRole("listitem").filter({ hasText: "盤" }).getByRole("button").click()
  await expect(card).toContainText("プラグイン「オセロ」がありません")
  await expect(card.getByRole("button", { name: "書庫に置く" })).toBeDisabled()
  await page.screenshot({ path: "e2e/.results/mail-attachment-lacking.png" })

  await pane.getByRole("listitem").filter({ hasText: "比べた図" }).getByRole("button").click()
  await page.screenshot({ path: "e2e/.results/mail-attachment-arrived.png" })
  await card.getByRole("button", { name: "書庫に置く" }).click()
  await expect(card).toContainText(/「\d{4}-\d{2}-\d{2}」に置きました/)
  await page.screenshot({ path: "e2e/.results/mail-attachment-placed.png" })
  const mails = (await (await page.request.get("/api/data")).json()) as {
    records: Record<string, Record<string, { props?: { placed?: { id: string } } }>>
  }
  const placed = Object.values(mails.records["@matomezu/base:mail"] ?? {}).find(m => m.props?.placed)?.props?.placed
  expect(placed).toBeDefined()
  expect(placed!.id).not.toBe(drawing)
  expect(await userPerform(page, "@matomezu/base:entry-trash", { entry: placed!.id })).toMatchObject({ ok: true })
  await expect(card.getByRole("button", { name: "書庫に置く" })).toBeEnabled()
  await card.getByRole("button", { name: "書庫に置く" }).click()
  await card.getByRole("button", { name: "開く", exact: true }).click()
  await expect(page.locator("[data-stage]").first()).toBeVisible()
  await page.screenshot({ path: "e2e/.results/mail-attachment-opened.png" })
})

// ほかのホストの利用者 taro から手紙が届いた事にする（運搬ファイルと画像はもう置き場にあるので、取りに行かない）
async function receiveLetter(
  page: Page,
  letter: { title: string; attachment: { file: string; [field: string]: unknown } },
) {
  const got = await page.request.post("/api/received-for-test", {
    data: {
      id: letter.title,
      from: { host: TARO_HOST, workroom: "" },
      to: { host: "", workroom: "" },
      text: "",
      sentAt: new Date().toISOString(),
      sender: "user",
      plugin: "@matomezu/base",
      receiver: { receiver: "@matomezu/base:mail-receive" },
      args: { ...letter, body: "見てください" },
      carryFile: letter.attachment.file,
    },
  })
  expect(await got.json()).toMatchObject({ ok: true })
}
