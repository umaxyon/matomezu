// コントロールセンターを狭めても、既に開いている画面と選択を保つ。
import { expect, type Page, test } from "./fixtures"
import { aiPerform, joinInNewWorkroom, userPerform } from "./helpers/ai"
import { readyToMail } from "./helpers/mail-hosts"
import { addProject, boardEntered } from "./helpers/taskboard"

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true }).first()
}
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 420, height: 900 })
  await page.goto("/")
})

test("参加者を開いて幅を戻すと、選んだ部屋と書庫の入力が残る", async ({ page }) => {
  await joinInNewWorkroom(page, { name: "sub6_work", bird: "@matomezu/base:bird-kind-inko" })
  await button(page, "書庫").click()
  const field = page.getByRole("textbox", { name: "名前で検索" })
  await field.fill("入力途中")
  await button(page, "参加者").click()
  await button(page, "sub6_work").click()
  const room = page.locator("[data-workroom-panel]")
  await expect(room).toContainText("sub6_work")
  await room.getByRole("button").first().click()
  await expect(room.getByRole("button").first()).toHaveAttribute("aria-expanded", "true")
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(page.getByRole("heading", { name: "ワークルーム/参加者" })).toBeVisible()
  await page.setViewportSize({ width: 999, height: 550 })
  await expect(button(page, "参加者")).toBeVisible()
  await page.setViewportSize({ width: 1000, height: 550 })
  await expect(button(page, "参加者")).toBeHidden()
  await expect(field).toHaveValue("入力途中")
  await expect(room).toContainText("sub6_work")
  await expect(room).toBeInViewport({ ratio: 1 })
})

test("書庫の木と中身を行き来し、最大化を戻す", async ({ page }) => {
  await button(page, "書庫").click()
  const tree = page.getByRole("navigation", { name: "フォルダ", exact: true })
  await tree.getByRole("button", { name: "書庫", exact: true }).click()
  await expect(page.locator("[data-library-tree]")).toHaveAttribute("inert", "")
  await expect(page.locator("[data-library-contents] [data-folded]")).toHaveAttribute("inert", "")
  await button(page, "新規作成 ⌄").click()
  await expect(button(page, "フォルダ新規作成")).toBeVisible()
  await button(page, "‹ 書庫ツリーへ").click()
  await expect(tree).toBeVisible()
  await expect(page.locator("[data-library-contents]")).toHaveAttribute("inert", "")
  await button(page, "最大化").click()
  await expect(button(page, "参加者")).toBeHidden()
  await button(page, "元の大きさに戻す").click()
  await expect(button(page, "参加者")).toBeVisible()
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(tree).toBeVisible()
  await expect(button(page, "ブック新規作成")).toBeVisible()
})

test("開いているフォルダの中の物を木で押し直しても中身が出て、ほかのフォルダへ移ると作るボタンは畳まれる", async ({
  page,
}) => {
  await button(page, "書庫").click()
  const tree = page.getByRole("navigation", { name: "フォルダ", exact: true })
  const contents = page.locator("[data-library-contents]")
  const creates = contents.locator("[data-folded]")
  await tree.getByRole("button", { name: "書庫", exact: true }).click()
  await button(page, "新規作成 ⌄").click()
  await button(page, "ページ新規作成").click()
  await page.getByRole("menu").getByRole("menuitem", { name: "図面" }).click()
  const dialog = page.getByRole("dialog", { name: "新しい図面" })
  await dialog.getByLabel("名前", { exact: true }).fill("外の図")
  await dialog.getByRole("button", { name: "作成" }).click()
  await expect(dialog).toBeHidden()

  const row = tree.getByRole("button", { name: "外の図", exact: true })
  for (let i = 0; i < 2; i++) {
    await button(page, "‹ 書庫ツリーへ").click()
    await expect(contents).toHaveAttribute("inert", "")
    await row.click()
    await expect(contents).not.toHaveAttribute("inert", "")
  }

  await button(page, "‹ 書庫ツリーへ").click()
  await tree.getByRole("button", { name: "ドキュメント", exact: true }).click()
  await button(page, "新規作成 ⌄").click()
  await expect(creates).not.toHaveAttribute("inert", "")
  await contents.getByRole("navigation", { name: "場所" }).getByRole("button", { name: "書庫", exact: true }).click()
  await expect(creates).toHaveAttribute("inert", "")
})

test("ツアーが作るボタンを指す間は、狭い幅でも中身と作るボタンを出す", async ({ page }) => {
  await button(page, "メニュー").click()
  await button(page, "matomezu ヘルプセンター").click()
  const editing = page.getByRole("listitem").filter({ hasText: "ページの直し方" })
  await editing.getByRole("button", { name: "始める" }).click()
  await expect(page.getByRole("dialog", { name: "ツアー" }).getByText("ここから新しく作ります")).toBeVisible()
  await expect(page.locator("[data-library-contents]")).not.toHaveAttribute("inert", "")
  await expect(page.locator("[data-library-contents] [data-folded]")).toHaveAttribute("data-folded", "false")
})

test("郵便一覧に戻って同じ郵便を開き直せる", async ({ page }) => {
  const { headers } = await joinInNewWorkroom(page, { name: "sub6_work", bird: "@matomezu/base:bird-kind-inko" })
  await aiPerform(
    page,
    {
      action: "@matomezu/base:mail-send",
      args: { from: "sub6_work", title: "目次の確認", body: "見出しを確認してください。" },
    },
    headers,
  )
  await button(page, "郵便箱").click()
  const mail = page.getByRole("region", { name: "郵便箱", exact: true })
  const title = mail.getByText("目次の確認", { exact: true }).filter({ visible: true })
  await title.click()
  await expect(mail.getByText("見出しを確認してください。")).toBeVisible()
  await button(page, "‹ 受信トレイ").click()
  await title.click()
  await expect(mail.getByText("見出しを確認してください。")).toBeVisible()
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(title).toHaveCount(2)
})

test("郵便を読んだあと、ほかのタブから戻ると一覧が出て、同じ郵便を開き直せる", async ({ page }) => {
  const { headers } = await joinInNewWorkroom(page, { name: "sub6_work", bird: "@matomezu/base:bird-kind-inko" })
  await aiPerform(
    page,
    {
      action: "@matomezu/base:mail-send",
      args: { from: "sub6_work", title: "目次の確認", body: "見出しを確認してください。" },
    },
    headers,
  )
  await button(page, "郵便箱").click()
  const mail = page.getByRole("region", { name: "郵便箱", exact: true })
  await mail.getByText("目次の確認", { exact: true }).filter({ visible: true }).click()
  await expect(mail).toHaveAttribute("data-single", "reader")
  await button(page, "‹ 受信トレイ").click()
  await mail.getByRole("tab", { name: "質問" }).click()
  await expect(mail).toHaveAttribute("data-single", "list")
  await mail.getByRole("tab", { name: "AI" }).click()
  await expect(mail).toHaveAttribute("data-single", "list")
  await mail.getByText("目次の確認", { exact: true }).filter({ visible: true }).click()
  await expect(mail).toHaveAttribute("data-single", "reader")
})

test("長い参加者一覧とほかのホストは一緒に送り、詳細は固定する", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await readyToMail(page)
  for (let n = 0; n < 15; n++) {
    await userPerform(page, "@matomezu/base:workroom-add", { name: `room${n}`, bird: "@matomezu/base:bird-kind-inko" })
  }
  await page.setViewportSize({ width: 420, height: 560 })
  await button(page, "参加者").click()
  const list = page.locator('[data-mode="people"]')
  const host = page.locator("[data-paired-host]")
  const arrow = host.locator("button[aria-expanded]")
  await arrow.click()
  await expect(arrow).toHaveAttribute("aria-expanded", "true")
  expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await host.getByRole("button", { name: /つながっていない ?taro/ }).click()
  const room = page.locator("[data-workroom-panel]")
  await expect(room).toContainText("taro")
  await room.getByRole("button").first().click()
  await expect(room.getByRole("button", { name: "このホストの様子" })).toBeVisible()
  await expect(room).toBeInViewport({ ratio: 1 })
  await expect(arrow).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1000, height: 800 })
  await expect(host).toHaveAttribute("data-selected", "true")
  await expect(arrow).toHaveAttribute("aria-expanded", "true")
})

test("郵便箱の実幅が640pxを境に切り替わり、メニューから設定に届く", async ({ page }) => {
  await button(page, "メニュー").click()
  await expect(page.locator('[data-mode="menu"] > [data-side="people"]').first()).toHaveAttribute("inert", "")
  await expect(button(page, "全体設定")).toBeVisible()
  await button(page, "メニュー").click()
  await button(page, "郵便箱").click()
  const mail = page.getByRole("region", { name: "郵便箱", exact: true })
  await expect(mail).toHaveAttribute("data-single", "list")
  await expect(mail.locator("[data-mail-reader]")).toHaveAttribute("inert", "")
  const frame = 420 - (await mail.evaluate(el => el.clientWidth))
  await page.setViewportSize({ width: frame + 639, height: 900 })
  await expect(mail).toHaveAttribute("data-single", "list")
  await page.setViewportSize({ width: frame + 640, height: 900 })
  await expect(mail).not.toHaveAttribute("data-single", "list")
  await expect(mail.locator("[data-mail-reader]")).not.toHaveAttribute("inert", "")
})

test("参加者リストを隠し、ほかのホストも出ていなければ、［参加者］のボタンも出ない", async ({ page }) => {
  await expect(button(page, "参加者")).toBeVisible()
  await userPerform(page, "@matomezu/base:settings-set", {
    values: {
      "@matomezu/base:ui-mapping-changes": {
        "@matomezu/control-center:side-column": { hidden: ["@matomezu/control-center:participant-list"] },
      },
    },
  })
  await expect(page.getByRole("button", { name: "参加者", exact: true })).toBeHidden()
  await expect(button(page, "メニュー")).toBeVisible()
  // 隠すのをやめれば、読み直さなくてもボタンが戻る
  await userPerform(page, "@matomezu/base:settings-set", { values: { "@matomezu/base:ui-mapping-changes": {} } })
  await expect(button(page, "参加者")).toBeVisible()
})

test("しおりが5本と残数でも、参加者と郵便箱を押せる", async ({ page }) => {
  const { headers } = await joinInNewWorkroom(page, { name: "sub6_work", bird: "@matomezu/base:bird-kind-inko" })
  for (const n of [1, 2, 3, 4, 5, 6]) {
    await aiPerform(
      page,
      { action: "@matomezu/base:mail-send", args: { from: "sub6_work", title: `お知らせ${n}`, body: `本文${n}` } },
      headers,
    )
  }
  await expect(button(page, "ほか 1 件")).toBeVisible()
  const people = button(page, "参加者")
  const first = button(page, "お知らせ1")
  await expect
    .poll(async () => await people.evaluate(el => el.getBoundingClientRect().right))
    .toBeLessThanOrEqual(await first.evaluate(el => el.getBoundingClientRect().left))
  await button(page, "郵便箱").click()
  await people.click()
  await first.click()
  await expect(
    page.getByRole("region", { name: "郵便箱", exact: true }).getByText("本文1", { exact: true }),
  ).toBeVisible()
  await expect(people).toHaveAttribute("aria-pressed", "false")
})

test("検索結果から木へ戻り、検索語を消しても続けて入力できる", async ({ page }) => {
  await button(page, "書庫").click()
  const field = page.getByRole("textbox", { name: "名前で検索" })
  await field.fill("ドキュメント")
  await field.press("Enter")
  await button(page, "‹ 書庫ツリーへ").click()
  await expect(field).toHaveValue("ドキュメント")
  await expect(page.locator("[data-library-contents]")).toHaveAttribute("inert", "")
  await field.press("Enter")
  await expect(page.locator("[data-library-contents]")).not.toHaveAttribute("inert", "")
  await button(page, "‹ 書庫ツリーへ").click()
  await field.fill("")
  await expect(field).toBeFocused()
  await page.keyboard.type("next")
  await expect(field).toHaveValue("next")
})

test("タスクボードの題と操作は収まらなければ二段になり、レーンだけ横に送れる", async ({ page }) => {
  await addProject(page, { name: "ヘルプセンター" })
  const board = page.locator("[data-board]").first()
  await boardEntered(board)
  const title = board.getByRole("heading", { name: "ヘルプセンター" })
  const tabs = board.locator("[data-board-switch]")
  const lanes = board.locator("[data-lane-max]")
  const top = () => title.evaluate(el => el.getBoundingClientRect().top)
  const line = () => tabs.evaluate(el => el.getBoundingClientRect().top)
  await expect.poll(async () => (await line()) - (await top())).toBeGreaterThan(15)
  const before = await title.boundingBox()
  expect(before!.height).toBeLessThanOrEqual(18)
  await lanes.evaluate(el => {
    el.scrollLeft = el.scrollWidth
  })
  expect(await lanes.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
  expect(await title.boundingBox()).toEqual(before)
  expect(await board.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  const last = board.locator("[data-lane]").last()
  await last.getByRole("button", { name: "最大化" }).click()
  await expect(lanes).toHaveAttribute("data-lane-max", "true")
  await expect(button(page, "参加者")).toBeHidden()
  await last.getByRole("button", { name: "元の大きさに戻す" }).click()
  await expect(button(page, "参加者")).toBeVisible()
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: width === 768 ? 1024 : 800 })
    await expect.poll(async () => Math.abs((await line()) - (await top()))).toBeLessThan(4)
  }
})

test("長いプロジェクト名でも操作を帯の中に残す", async ({ page }) => {
  const name = "書庫と郵便箱の使い方を紹介するヘルプセンターの更新作業"
  await addProject(page, { name })
  const board = page.locator("[data-board]").first()
  await boardEntered(board)
  const title = board.getByRole("heading", { name })
  await expect(title).toBeVisible()
  expect((await title.boundingBox())!.height).toBeLessThanOrEqual(18)
  await expect(button(page, "チケット追加")).toBeInViewport({ ratio: 1 })
  await expect(button(page, "ストーリーマップ")).toBeInViewport({ ratio: 1 })
  expect(await board.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
})

test("画面のあらましで参加者と下枠のボタンを指す間だけ開く", async ({ page }) => {
  await joinInNewWorkroom(page, { name: "sub6_work", bird: "@matomezu/base:bird-kind-inko" })
  await button(page, "メニュー").click()
  await button(page, "matomezu ヘルプセンター").click()
  const overview = page.getByRole("listitem").filter({ hasText: "画面のあらまし" })
  await overview.getByRole("button", { name: "始める" }).click()
  const tour = page.getByRole("dialog", { name: "ツアー" })
  let previous = 1
  for (const at of [1, 2, 3, 4, 5, 6, 7, 8, 7]) {
    if (at > 1) await page.keyboard.press(at < previous ? "ArrowLeft" : "ArrowRight")
    previous = at
    await expect(tour.getByText(`${at} / 12`)).toBeVisible()
    await expect(page.locator("dialog[data-cutout]:not([data-settling])")).toBeVisible()
    if (at === 6) await expect(page.locator('[data-mode="people"]:visible')).toBeVisible()
    if (at >= 7) {
      await expect(page.locator("[data-workroom-panel]:visible button[aria-expanded]").first()).toHaveAttribute(
        "aria-expanded",
        String(at === 8),
      )
      await expect(tour.getByText("（指す物は今の画面に出ていません）")).toHaveCount(0)
    }
  }
})
