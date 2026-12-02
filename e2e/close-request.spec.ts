// クローズリクエスト: AI が今の作業（チケット）を閉じてよいか尋ねると、参加者リストのその AI の行の名前の横に封筒が点滅し、
// 押すと開く吹き出しの［閉じてOK］でチケットが完了のレーンへ動く。閉じると封筒は消え、郵便は見たことになる（しおりも消える）。
// 郵便の行き先はそのチケットで、吹き出しの行き先のボタンでチケットスクリーンが開く
import { aiAuth, expect, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; doneLane: string; lanes: { kind: string; id: string; working?: boolean }[] }
type Ticket = { id: string; lane: string }
type Mail = { from: string; to?: unknown; visitedAt?: string }
const NOW = "2026-12-01T00:00:00.000Z"

// AI を 1 人参加させ、名前 name のワークルームに受け入れる。そのワークルームの id と、その AI として行うときのヘッダを返す
async function member(page: Page, name: string) {
  const joined = (await (
    await page.request.post("/api/ai/join", {
      headers: aiAuth(),
      data: {
        ai: "claude",
        model: "opus-5",
        env: "wsl-linux",
        sessionName: name,
        link: `link-${name}`,
        sessionId: `s-${name}`,
      },
    })
  ).json()) as { participant: string }
  const perform = async (action: string, args: object, on?: object) =>
    (await (
      await page.request.post("/api/perform", {
        data: { actions: [{ action, args, ...(on ? { on } : {}), lang: "ja", ids: [`room-${name}`], now: NOW }] },
      })
    ).json()) as { result?: { workroom: string } }
  const room = (await perform("@matomezu/base:workroom-add", { name, bird: "inko" })).result?.workroom ?? ""
  await perform("@matomezu/base:participant-accept", { workroom: room }, { record: joined.participant })
  return { room, headers: { ...aiAuth(), "X-Matomezu-Participant": joined.participant } }
}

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
  const { room, headers } = await member(page, "とじ")
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: "閉じる確かめ", lane: doing, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const ticket = added.result.ticket as string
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
  const bubble = page.getByRole("dialog", { name: "答えを待つ郵便" })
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
  const { room, headers } = await member(page, "ゆき")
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
  expect((await mailOf())?.to).toEqual({ kind: "@matomezu/taskboard:ticket", id: added.result.ticket })

  await page.getByRole("listitem").filter({ hasText: "ゆき" }).locator("[data-mail-notice]").click()
  const bubble = page.getByRole("dialog", { name: "答えを待つ郵便" })
  await bubble.getByRole("button", { name: "チケット表示", exact: true }).click()
  await expect(
    page.getByRole("region", { name: "チケット" }).first().getByRole("heading", { name: "行き先の確かめ" }),
  ).toBeVisible()
  await expect.poll(async () => (await mailOf())?.visitedAt).toBeTruthy()
})
