// 送信トレイ: フッタメニューのボタンで左サイドパネルを開くと、開いているブックの伝言とマークがページごとに、新しい順に並ぶ。
// 伝言の行を押すと、その伝言がそばのスタンドに出る（左サイドパネルは閉じない）。マークの行は付けた物へ移るだけ。取消で消える。外を押しても閉じない。AI が読むと既読になる
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { addList, addRow } from "./helpers/list"
import { noteStand, noteText, pointOut, tellStand, writeNote } from "./helpers/note"
import { openOutbox } from "./helpers/outbox"
import { addBox, items } from "./helpers/paper"
import { leftSidePanel } from "./helpers/side-panel"
import { splitWith } from "./helpers/split"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

test("左サイドパネルの送信トレイに、伝言とマークが新しい順に並ぶ。伝言の行を押すとそばのスタンドに出る（閉じない）。マークの行は物へ移るだけ。取消は確かめてから消える。外を押しても閉じず、閉じるボタンで閉じる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await addBox(page, 500, 150, "二")
  await writeNote(page, items(page).filter({ hasText: "一" }), "一つ目を見て")
  await pointOut(page, items(page).filter({ hasText: "二" }))

  await openOutbox(page)
  await expect(leftSidePanel(page).getByRole("tab", { name: "送信トレイ" })).toHaveAttribute("aria-selected", "true")
  const rows = leftSidePanel(page).getByRole("listitem")
  // 新しい順（後から付けたマークが上）。マークは付けた物の名前を出す
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText("二")
  await expect(rows.nth(1)).toContainText("一つ目を見て")
  await page.keyboard.press("Escape")
  await expect(leftSidePanel(page)).toHaveCount(0)

  // 伝言の行を押すと、そばのスタンドに出る（左サイドパネルは閉じない）
  await openOutbox(page)
  await rows.nth(1).getByRole("button").first().click()
  await expect(leftSidePanel(page)).toBeVisible()
  await expect(noteText(noteStand(page))).toHaveValue("一つ目を見て")
  const one = (await items(page).filter({ hasText: "一" }).boundingBox())!
  expect((await noteStand(page).boundingBox())!.x).toBeGreaterThan(one.x)
  await noteText(noteStand(page)).press("Escape")
  await expect(noteStand(page)).toHaveCount(0)

  // マークの行を押すと、物へ移るだけ（スタンドは出ず、左サイドパネルも閉じない）
  await rows.nth(0).getByRole("button").first().click()
  await expect(leftSidePanel(page)).toBeVisible()
  await expect(noteStand(page)).toHaveCount(0)
  await expect(tellStand(page)).toHaveCount(0)

  // 取消で消える。外を押しても閉じず、閉じるボタンで閉じる
  // 取消は確かめてから消す（やめるなら消さない）
  await leftSidePanel(page).getByRole("button", { name: "一つ目を見てを取り消す" }).click()
  const ask = leftSidePanel(page).getByRole("group", { name: "取り消しますか？" })
  await ask.getByRole("button", { name: "やめる" }).click()
  await expect(rows).toHaveCount(2)
  await leftSidePanel(page).getByRole("button", { name: "一つ目を見てを取り消す" }).click()
  await ask.getByRole("button", { name: "取消" }).click()
  await expect(rows).toHaveCount(1)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveCount(0)
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + paper.width - 40, paper.y + 400)
  await expect(leftSidePanel(page)).toBeVisible()
  await leftSidePanel(page).getByRole("button", { name: "左サイドパネルを閉じる" }).click()
  await expect(leftSidePanel(page)).toHaveCount(0)
})

test("AI が伝言を読むと、上からマーキーが下りて「AIが伝言を読みました」と流れ、送信トレイの行が既読になり、吹き出しが緑の丸のチェックに替わる", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  const perform = (data: { action: string; args: object; on?: object }) => aiPerform(page, data, ai)
  await openFirstBook(page)
  await page.bringToFront()
  await expect
    .poll(async () => (await page.request.get("/api/ai/view", { headers: ai })).json())
    .toHaveProperty("stage")
  const {
    entry: { id: book },
    page: shown,
  } = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as {
    entry: { id: string }
    page: string
  }
  await addBox(page, 200, 150, "一")
  await writeNote(page, items(page).filter({ hasText: "一" }), "読んで", undefined, true)
  await openOutbox(page)
  const row = leftSidePanel(page).getByRole("listitem")
  await expect(row).toContainText("読んで")
  await expect(row).not.toContainText("既読")
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveText("読んで")
  await expect(bubble).not.toHaveAttribute("data-read", "true")
  const note = (
    (await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json()).annotations as { id: string }[]
  )[0]!.id
  expect(await perform({ action: "@matomezu/base:note-read", args: { note }, on: { page: shown } })).toMatchObject({
    ok: true,
  })
  await expect(page.getByRole("status").filter({ hasText: "AIが伝言を読みました" })).toBeVisible()
  await expect(row).toContainText("既読")
  // 吹き出しは、読んだ印の緑の丸のチェックに替わる（文は出さない）
  await expect(bubble).toHaveAttribute("data-read", "true")
  await expect(bubble.locator("[data-read-check]")).toBeVisible()
  await expect(bubble).toHaveText("")
  // 流し終えたら消える
  await expect(page.getByRole("status").filter({ hasText: "AIが伝言を読みました" })).toHaveCount(0)
})

test("開いているブックが替わっても、左サイドパネルは閉じない", async ({ page }) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await page.bringToFront()
  await expect
    .poll(async () => (await page.request.get("/api/ai/view", { headers: ai })).json())
    .toHaveProperty("stage")
  const made = await (
    await page.request.post("/api/ai/perform", {
      headers: ai,
      data: {
        action: "@matomezu/base:book-create",
        args: { title: "ほかの" },
      },
    })
  ).json()
  await openOutbox(page)
  await page.request.post("/api/ai/show", { headers: ai, data: { book: made.result.book } })
  await expect(page.getByRole("tablist", { name: "ほかの" })).toBeVisible()
  await expect(leftSidePanel(page)).toBeVisible()
})

test("分けているとき左サイドパネルを開くと、窓の左に出て、画面ごと右へ押し縮める（どちらのステージの幅も 0 にならない）。閉じると分けた幅に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await splitWith(page, "画面の構成")
  const stages = page.locator("[data-stage]")
  await expect(stages).toHaveCount(2)
  const before = (await stages.nth(1).boundingBox())!
  await pickFromMenu(page, "左サイドパネルを開く", 1)
  await expect(leftSidePanel(page)).toBeVisible()
  const side = (await leftSidePanel(page).boundingBox())!
  expect(side.x).toBe(0)
  expect(side.width).toBe(400)
  await expect.poll(async () => Math.round((await stages.nth(1).boundingBox())!.width)).toBeLessThan(before.width)
  const left = (await stages.nth(0).boundingBox())!
  expect(left.width).toBeGreaterThan(50)
  expect(left.x).toBeGreaterThanOrEqual(399)
  await page.keyboard.press("Escape")
  await expect(leftSidePanel(page)).toHaveCount(0)
  await expect.poll(async () => Math.round((await stages.nth(1).boundingBox())!.width)).toBe(Math.round(before.width))
})

test("コントロールセンターをカレントスクリーンにしても左サイドパネルは残り、コントロールセンターは右へ押し縮められる。外を押しても閉じない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await openOutbox(page)
  await pickFromMenu(page, "コントロールセンター")
  await expect(page.getByRole("heading", { name: "コントロールセンター" })).toBeVisible()
  await expect(leftSidePanel(page)).toBeVisible()
  const side = (await leftSidePanel(page).boundingBox())!
  expect(side.x).toBe(0)
  const centerBox = (await page.getByRole("heading", { name: "コントロールセンター" }).boundingBox())!
  expect(centerBox.x).toBeGreaterThanOrEqual(side.width - 1)
  await expect(leftSidePanel(page).getByRole("tab", { name: "送信トレイ" })).toHaveAttribute("aria-selected", "true")
  // 外（コントロールセンター）を押しても閉じない
  await page.getByRole("heading", { name: "参加者" }).click()
  await expect(leftSidePanel(page)).toBeVisible()
})

test("リストの中のスクロールの奥の行に付けた伝言の行を押すと、リストもスクロールしてその行を見せ、行のそばのスタンドに伝言が出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const list = await addList(page, "多い")
  for (const n of [1, 2, 3, 4, 5]) await addRow(page, list, `行 ${n}`)
  const rows = list.locator("ul").locator("..")
  const last = list.getByRole("listitem").last()
  await writeNote(page, last, "奥の行")
  await rows.evaluate(el => {
    el.scrollTop = 0
  })
  await openOutbox(page)
  await leftSidePanel(page).getByRole("listitem").filter({ hasText: "奥の行" }).getByRole("button").first().click()
  await expect(noteText(noteStand(page))).toHaveValue("奥の行")
  await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const box = (await rows.boundingBox())!
  const row = (await last.boundingBox())!
  expect(row.y).toBeGreaterThanOrEqual(box.y - 1)
  expect(row.y + row.height).toBeLessThanOrEqual(box.y + box.height + 1)
})
