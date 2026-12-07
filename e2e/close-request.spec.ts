// クローズリクエスト: AI が今の作業（チケット）を閉じてよいか尋ねると、参加者リストのその AI の行の名前の横に封筒が点滅し、
// 押すと開く吹き出しの［閉じてOK］でチケットが完了のレーンへ動く。閉じると封筒は消え、郵便は見たことになる（しおりも消える）。
// 郵便の行き先はそのチケットで、吹き出しの行き先のボタンでチケットスクリーンが開く
import { expect, test } from "./fixtures"
import { aiPerform, fullIds, joinParticipant } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; doneLane: string; lanes: { kind: string; id: string; working?: boolean }[] }
type Ticket = { id: string; lane: string }
type Mail = { from: string; to?: unknown; visitedAt?: string }
const NOW = "2026-12-01T00:00:00.000Z"

test("参加者リストの行の封筒の吹き出しで［閉じてOK］を押すと、尋ねていたチケットが閉じ、封筒としおりが消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0)
    expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const doing = project.lanes.find(l => l.kind === "lane" && l.working === true && l.id !== project.doneLane)!.id
  // ワークルーム「とじ」の AI が担当の、作業中のチケット。これがそのワークルームの今の作業になる
  const { room, headers } = await joinParticipant(page, "とじ", { bird: "inko", ids: ["room-とじ"], now: NOW })
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: "閉じる確かめ", lane: doing, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const ticket = (await fullIds(page, added.result)).ticket as string
  const asked = await aiPerform(
    page,
    { action: "@matomezu/base:close-request-open", args: { title: "閉じる確かめ 済み", body: "長い話は郵便に" } },
    headers,
  )
  expect(asked.ok).toBe(true)

  const row = page.getByRole("listitem").filter({ hasText: "とじ" })
  const notice = row.locator("[data-mail-notice]")
  const bookmark = page.getByRole("button", { name: "閉じる確かめ 済み", exact: true })
  await expect(bookmark).toBeVisible()
  await expect(notice).toBeVisible()
  await notice.click()
  const bubble = page.getByRole("dialog", { name: "あなたの答えを待っています" })
  // 吹き出しは題とボタンだけで、本文は出さない
  await expect(bubble).toContainText("閉じる確かめ 済み")
  await expect(bubble).not.toContainText("長い話は郵便に")
  await bubble.getByRole("button", { name: "閉じてOK" }).click()

  await expect
    .poll(
      async () =>
        (await storedRecords<Ticket>(page.request, "@matomezu/taskboard:ticket")).find(t => t.id === ticket)?.lane,
    )
    .toBe(project.doneLane)
  await expect(notice).toHaveCount(0)
  await expect(bookmark).toHaveCount(0)
})

test("クローズリクエスト郵便の行き先はそのチケットで、吹き出しの行き先のボタンでチケットスクリーンが開き、行き先を見たことになる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0)
    expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const doing = project.lanes.find(l => l.kind === "lane" && l.working === true && l.id !== project.doneLane)!.id
  const { room, headers } = await joinParticipant(page, "ゆき", { bird: "inko", ids: ["room-ゆき"], now: NOW })
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: "行き先の確かめ", lane: doing, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const asked = await aiPerform(
    page,
    { action: "@matomezu/base:close-request-open", args: { title: "行き先の確かめ 済み" } },
    headers,
  )
  expect(asked.ok).toBe(true)
  const mailOf = async () =>
    (await storedRecords<Mail>(page.request, "@matomezu/base:mail")).find(m => m.from === "ゆき")
  expect((await mailOf())?.to).toEqual({
    kind: "@matomezu/taskboard:ticket",
    id: (await fullIds(page, added.result)).ticket,
  })

  await page.getByRole("listitem").filter({ hasText: "ゆき" }).locator("[data-mail-notice]").click()
  const bubble = page.getByRole("dialog", { name: "あなたの答えを待っています" })
  await bubble.getByRole("button", { name: "チケット表示", exact: true }).click()
  await expect(
    page.getByRole("region", { name: "チケット" }).first().getByRole("heading", { name: "行き先の確かめ" }),
  ).toBeVisible()
  await expect.poll(async () => (await mailOf())?.visitedAt).toBeTruthy()
})
