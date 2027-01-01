// 待ち催促: 作業中の AI が利用者を待ったまま長く動かないと、常駐が送り手 matomezu の郵便を 1 通足す（決めるのと送るのは Go と bun のテスト。ここでは送るアクションを利用者として行う）。
// 郵便箱の AI のタブに入り、送り手の所に matomezu の印が出る。選ぶと AI待機対象ごとに題と開く口が並び、［郵便を開く］で待っている郵便を選ぶ。
// ツールの許可は AI の画面で答える。Codex CLI なら設定の案内も開ける。AI待機対象に全部答えると、既読にならずに「回答済み」と出る
import { expect, test } from "./fixtures"
import { aiPerform, fullIds, joinParticipant, userPerform } from "./helpers/ai"
import { letter, mailboxPane } from "./helpers/mail"
import { storedRecords } from "./helpers/stored"
import { addProject } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; workingLane?: string; doneLane: string; lanes: { kind: string; id: string }[] }
type Mail = { id: string; mail: string; seenAt?: string }
const NOW = "2026-12-01T00:00:00.000Z"

test("待ち催促の郵便は AI のタブに matomezu の印で入り、AI待機対象ごとの開く口で待っている郵便を開ける。答えると既読にならずに回答済みと出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  await userPerform(page, "@matomezu/workflow:workflow-save", {
    project: project.id,
    change: { kind: "git", git: "none" },
  })
  const doing = project.lanes.find(l => l.id === project.workingLane)!.id
  const { room, headers } = await joinParticipant(page, "まち", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-まち"],
    now: NOW,
  })
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: "待つ確かめ", lane: doing, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const ticket = (await fullIds(page, added.result)).ticket as string
  // AI がクローズリクエストで利用者の答えを待つ
  const asked = await aiPerform(
    page,
    { action: "@matomezu/base:close-request-open", args: { title: "待つ確かめ 済み", checked: [], unchecked: [] } },
    headers,
  )
  expect(asked.ok).toBe(true)
  const waited = (await storedRecords<Mail>(page.request, "@matomezu/base:mail")).find(
    m => m.mail === "@matomezu/base:close-request-mail",
  )!.id
  const sent = await userPerform<{ mail: string }>(page, "@matomezu/base:wait-nudge", {
    workroom: room,
    room: "まち",
    work: { subject: "@matomezu/taskboard:ticket", id: ticket },
    workTitle: "待つ確かめ",
    minutes: 60,
    waits: [
      { kind: "mail", key: `mail:${waited}`, mail: waited },
      { kind: "permission", key: "permission:x" },
    ],
  })
  expect(sent.ok, JSON.stringify(sent)).toBe(true)
  const nudge = sent.result!.mail

  await page.getByRole("button", { name: "まち が 60 分待っています", exact: true }).click()
  const pane = mailboxPane(page)
  await expect(pane.getByRole("tab", { name: "AI", selected: true })).toBeVisible()
  const row = pane.getByRole("listitem").filter({ hasText: "まち が 60 分待っています" })
  await expect(row.locator("img")).toBeVisible()
  expect(await row.locator("img").evaluate(i => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(row).toContainText("matomezu")
  const read = letter(page)
  await expect(read).toContainText("あなたの答えを待ったまま 60 分動いていません")
  await expect(read).toContainText("待つ確かめ 済み")
  await expect(read).toContainText("ツールの使用の許可")
  await expect(read).toContainText("AI のプログラムの画面で答えてください")
  await expect(read.getByRole("button", { name: "Codex の設定を読む" })).toHaveCount(0)
  await read.getByRole("button", { name: "郵便を開く" }).click()
  await expect(letter(page)).toContainText("待つ確かめ 済み")
  await expect(letter(page)).not.toContainText("ツールの使用の許可")

  // AI待機対象に全部答えた（常駐が行う回答済みのアクション）。郵便は既読にならない
  expect((await userPerform(page, "@matomezu/base:wait-nudge-answered", {}, { record: nudge })).ok).toBe(true)
  await row.click()
  await expect(letter(page).getByText("回答済み")).toHaveCount(2)
  await expect(letter(page).getByRole("button", { name: "郵便を開く" })).toHaveCount(0)
})

for (const ai of ["codex", "codex-mcp-client 0.180.0"]) {
  test(`Codex CLI の許可を待つ郵便から設定のマニュアルを開ける（${ai}）`, async ({ page }) => {
    await page.goto(CONTROL_CENTER_URL)
    const { room } = await joinParticipant(page, "端末", { ai, aiUi: "terminal", now: NOW })
    const sent = await userPerform(page, "@matomezu/base:wait-nudge", {
      workroom: room,
      room: "端末",
      work: { subject: "@matomezu/taskboard:ticket", id: "ticket" },
      workTitle: "設定",
      minutes: 60,
      waits: [{ kind: "permission", key: "permission:x" }],
    })
    expect(sent.ok, JSON.stringify(sent)).toBe(true)
    await page.getByRole("button", { name: "端末 が 60 分待っています", exact: true }).click()
    await expect(letter(page).getByRole("button", { name: "Codex の設定を読む" })).toBeVisible()
    await letter(page).getByRole("button", { name: "Codex の設定を読む" }).click()
    await expect(
      page.locator("[data-book-name]").filter({ hasText: "Codex の設定" }).getByText("読み取り専用"),
    ).toBeVisible()
  })
}
