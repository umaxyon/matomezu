// チュートリアル: 使い方のツアーの一覧から始め、本当の画面の明るくした所だけを押して 4 つのツアーの場面を通す。
// ツアーの場面 2 は、個別指示で練習用の AI を担当にする道と、管理者に［振ってください］と頼む道がある。
// 練習で作った物は常駐に届かず、終えると画面からも消える
import type { Locator } from "@playwright/test"
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { userPerform } from "./helpers/ai"
import { directTab, tellStand } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { CONTROL_CENTER_URL } from "./helpers/url"

const TICKET = "@matomezu/taskboard:ticket"

// ツアーの場面を持つツアーの幕（今のツアーの場面の題で呼ぶ）の吹き出しに text が出るのを待って、target を押す
async function press(page: Page, text: string, target: Locator) {
  await expect(page.getByText(text)).toBeVisible()
  await target.click()
}

const go = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click()
const shot = (page: Page, name: string) =>
  process.env.TUTORIAL_SHOTS ? page.screenshot({ path: `${process.env.TUTORIAL_SHOTS}/${name}.png` }) : undefined

// 練習の物（プロジェクト・チケット・郵便・練習用の AI）が常駐に無い
async function nothingStored(page: Page) {
  for (const kind of [TICKET, "@matomezu/taskboard:project", "@matomezu/base:mail"])
    expect(await storedRecords(page.request, kind)).toEqual([])
  const rooms = await storedRecords<{ name: string }>(page.request, "@matomezu/base:workroom")
  expect(rooms.map(r => r.name)).not.toContain("練習用の AI")
}

// 本物の AI が参加していて、管理者でもある窓で、チュートリアルを始める
async function start(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  const rooms = await storedRecords<{ id: string; name: string }>(page.request, "@matomezu/base:workroom")
  expect(
    await userPerform(page, "@matomezu/base:admin-set", { workroom: rooms.find(r => r.name === "e2e")!.id }),
  ).toMatchObject({ ok: true })
  await page.getByRole("button", { name: "使い方のツアー" }).click()
  const row = page
    .getByRole("dialog", { name: "使い方のツアー" })
    .getByRole("listitem")
    .filter({ hasText: "チュートリアル" })
  await row.getByRole("button", { name: "始める" }).click()
}

// ツアーの場面 1: ［＋ チケット］で頼む
async function askAI(page: Page) {
  await expect(page.getByRole("heading", { name: "AI にやりたい事を頼む" })).toBeVisible()
  await shot(page, "1-explain")
  await go(page, "やってみる")
  // 右下のパネルは窓の中に収まる
  await expect(page.getByRole("button", { name: "代わりに進める" })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole("button", { name: "やめる", exact: true })).toBeInViewport({ ratio: 1 })
  await press(page, "［＋ チケット］を押します", page.getByRole("button", { name: "チケット追加" }))
  await expect(page.getByText("［伝言］を押します")).toBeVisible()
  await shot(page, "1-send")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(page.getByText("チケットが出来ました")).toBeVisible()
  await shot(page, "1-result")
  await go(page, "次の場面へ")
}

// ツアーの場面 2 の、チケットの伝言のスタンドを開く所まで
async function openTicketStand(page: Page) {
  await shot(page, "2-explain")
  await go(page, "やってみる")
  await press(page, "鳥ツールを押します", page.getByRole("button", { name: "選択ツール" }))
  await press(page, "チケットを押します", page.locator("[data-card]"))
  await expect(page.getByText("どちらかを押します")).toBeVisible()
  await shot(page, "2-stand")
}

test("チュートリアルを、明るくした所だけを押して最後まで通す。練習の物は常駐に届かず、終えると消える", async ({
  page,
}) => {
  await start(page)
  await askAI(page)
  await openTicketStand(page)
  await directTab(page)
  await press(page, "練習用の AI を選びます", tellStand(page).getByText("練習用の AI", { exact: true }))
  await shot(page, "2-hand")
  await press(page, "［担当にする］を押します", tellStand(page).getByRole("button", { name: "担当にする" }))
  await expect(page.getByText("AI が作業を始めました")).toBeVisible()
  await shot(page, "2-result")
  await go(page, "次の場面へ")

  await shot(page, "3-explain")
  await go(page, "やってみる")
  await press(page, "郵便箱を押します", page.getByRole("button", { name: /^郵便箱/ }))
  await press(page, "「質問」のタブを押します", page.getByRole("tab", { name: /質問/ }))
  await shot(page, "3-mail")
  await press(page, "届いた郵便を押します", page.getByRole("button", { name: /集まり方/ }).first())
  await press(page, "問いを開きます", page.getByRole("button", { name: "開く", exact: true }))
  await expect(page.getByText("好きな答えを選びます")).toBeVisible()
  await shot(page, "3-choice")
  await page.getByRole("button", { name: /オンライン/ }).click()
  await press(page, "［次へ］を押します", page.getByRole("button", { name: "次へ", exact: true }))
  // 右下のパネルは、押す所に重なるなら別の隅へ移る
  await expect(page.locator("[data-corner]")).toHaveAttribute("data-corner", "bottom-left")
  await shot(page, "3-submit")
  await press(page, "［サブミット］を押します", page.getByRole("button", { name: "サブミット", exact: true }))
  await expect(page.getByText("答えが AI に届きました")).toBeVisible()
  await shot(page, "3-result")
  await go(page, "次の場面へ")

  await shot(page, "4-explain")
  await go(page, "やってみる")
  await press(page, "郵便箱を押します", page.getByRole("button", { name: /^郵便箱/ }))
  await press(page, "「AI」のタブを押します", page.getByRole("tab", { name: /^AI/ }))
  await press(page, "届いた郵便を押します", page.getByRole("button", { name: /準備ができました/ }).first())
  await shot(page, "4-close")
  await press(page, "［閉じてOK］を押します", page.getByRole("button", { name: "閉じてOK" }))
  await expect(page.getByText("チケットが完了しました")).toBeVisible()
  // 画面が替わり終わると、完了のレーンに移ったチケットを明るくする
  await expect(page.locator("[data-card]")).toBeInViewport({ ratio: 1 })
  await expect(page.locator("section", { hasText: "チケットが完了しました" }).locator("[data-centered]")).toHaveCount(0)
  await shot(page, "4-result")
  await go(page, "次へ")
  await shot(page, "5-end")
  await go(page, "終わる")

  await expect(page.getByText("練習用のプロジェクト")).toHaveCount(0)
  await nothingStored(page)
})

test("［代わりに進める］だけでも、鳥ツールでチケットを押す所・送り先・郵便箱のタブも含めて最後まで進む", async ({
  page,
}) => {
  await start(page)
  for (const done of [
    "チケットが出来ました",
    "AI が作業を始めました",
    "答えが AI に届きました",
    "チケットが完了しました",
  ]) {
    await go(page, "やってみる")
    const instead = page.getByRole("button", { name: "代わりに進める" })
    const result = page.getByText(done, { exact: true })
    await expect(async () => {
      if (!(await result.isVisible())) await instead.click({ timeout: 500 })
      await expect(result).toBeVisible({ timeout: 300 })
    }).toPass({ timeout: 20_000 })
    await page.getByRole("button", { name: /^(次の場面へ|次へ)$/ }).click()
  }
  await expect(page.getByRole("heading", { name: "ひと通りできました" })).toBeVisible()
  await go(page, "終わる")
  await expect(page.getByText("練習用のプロジェクト")).toHaveCount(0)
  await nothingStored(page)
})

test("ツアーの場面 2 は、管理者に［振ってください］と頼んでも進み、途中でやめると練習の物が消える", async ({
  page,
}) => {
  await start(page)
  await askAI(page)
  await openTicketStand(page)
  await tellStand(page).getByRole("button", { name: "振ってください" }).click()
  await expect(page.getByText("AI が作業を始めました")).toBeVisible()
  await page.keyboard.press("Escape")
  await go(page, "開始前の場所に戻る")
  await expect(page.getByText("練習用のプロジェクト")).toHaveCount(0)
  expect(await storedRecords(page.request, TICKET)).toEqual([])
})
