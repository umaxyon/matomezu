// クローズリクエスト: AI が今の作業（チケット）を閉じてよいか尋ねると、参加者リストのその AI の行の名前の横に封筒が点滅し、
// 押すと開く吹き出しの［閉じてOK］でチケットが完了のレーンへ動く。閉じると封筒は消え、郵便は見たことになる（しおりも消える）。
// 郵便の行き先はそのチケットで、吹き出しの行き先のボタンでチケットスクリーンが開く
import { expect, test } from "./fixtures"
import { aiPerform, fullIds, joinParticipant, userPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { addProject } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; workingLane?: string; doneLane: string; lanes: { kind: string; id: string }[] }
type Ticket = { id: string; lane: string }
type Mail = { from: string; to?: unknown; visitedAt?: string }
const NOW = "2026-12-01T00:00:00.000Z"

test("参加者リストの行の封筒の吹き出しで［閉じてOK］を押すと、尋ねていたチケットが閉じ、封筒としおりが消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0) await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const doing = project.lanes.find(l => l.id === project.workingLane)!.id
  // Git を使わないプロジェクトでは、確認のボタンが［閉じてOK］になる
  const saved = await userPerform(page, "@matomezu/workflow:save", {
    project: project.id,
    change: { kind: "git", git: "none" },
  })
  expect(saved.ok, JSON.stringify(saved)).toBe(true)
  // ワークルーム「とじ」の AI が担当の、作業中のチケット。これがそのワークルームの今の作業になる
  const { room, headers } = await joinParticipant(page, "とじ", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-とじ"],
    now: NOW,
  })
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
    {
      action: "@matomezu/base:close-request-open",
      args: { title: "閉じる確かめ 済み", body: "長い話は郵便に", checked: [], unchecked: [] },
    },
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
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0) await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const doing = project.lanes.find(l => l.id === project.workingLane)!.id
  const { room, headers } = await joinParticipant(page, "ゆき", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-ゆき"],
    now: NOW,
  })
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
    {
      action: "@matomezu/base:close-request-open",
      args: { title: "行き先の確かめ 済み", checked: [], unchecked: [] },
    },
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

// 取り込む前に確認を受けるプロジェクト（初めの値）では、郵便に AI の確かめた事・確かめていない事が並び、ボタンは［取り込んで完了にして OK］。
// 押すと OK 済みになり（チケットは動かない）、AI が取り込んで完了にすると閉じたになる。［直しを頼む］で頼む文を送ると、取り下げになる
async function askedWithReport(
  page: Parameters<typeof aiPerform>[0],
  name: string,
  review: "before" | "both" = "before",
) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0) await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const saved = await userPerform(page, "@matomezu/workflow:save", {
    project: project.id,
    change: { kind: "git", git: "merge" },
  })
  expect(saved.ok, JSON.stringify(saved)).toBe(true)
  if (review === "both") {
    const changed = await userPerform(page, "@matomezu/workflow:save", {
      project: project.id,
      change: { kind: "scene", scene: "review", review, on: true, text: null },
    })
    expect(changed.ok, JSON.stringify(changed)).toBe(true)
  }
  const doing = project.lanes.find(l => l.id === project.workingLane)!.id
  const { room, headers } = await joinParticipant(page, name, {
    bird: "@matomezu/base:bird-kind-inko",
    ids: [`room-${name}`],
    now: NOW,
  })
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: `${name}の確かめ`, lane: doing, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const ticket = (await fullIds(page, added.result)).ticket as string
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/base:close-request-open",
      args: { title: `${name}の確かめ 済み`, body: "変更内容です", checked: ["単体テスト"], unchecked: ["実機の画面"] },
    },
    headers,
  )
  expect(asked.ok, JSON.stringify(asked)).toBe(true)
  const request = (await fullIds(page, asked.result)).request as string
  await page.getByRole("listitem").filter({ hasText: name }).locator("[data-mail-notice]").click()
  const bubble = page.getByRole("dialog", { name: "あなたの答えを待っています" })
  return { project, ticket, request, headers, bubble }
}
const stateOf = async (page: Parameters<typeof aiPerform>[0], id: string) =>
  (
    await storedRecords<{ id: string; state: string; revise?: string }>(page.request, "@matomezu/base:close-request")
  ).find(r => r.id === id)

test("吹き出しと郵便箱で確認項目・チケット表示・返事の順に行を分ける", async ({ page }) => {
  const { bubble } = await askedWithReport(page, "ならび", "both")
  const label = "取り込んでからもう一度確認して OK"
  const letter = page.getByRole("article").filter({ hasText: "変更内容です" })
  const checkRows = async (view: typeof bubble) => {
    const ticket = view.getByRole("button", { name: "チケット表示" })
    const ok = view.getByRole("button", { name: label })
    const revise = view.getByRole("button", { name: "直しを頼む" })
    // 郵便箱が開く動きが止まってから位置を測る
    await ok.click({ trial: true })
    const report = await view.getByText("実機の画面").boundingBox()
    const place = await ticket.boundingBox()
    const answer = await ok.boundingBox()
    const changes = await revise.boundingBox()
    expect(report!.y + report!.height).toBeLessThan(place!.y)
    expect(place!.y + place!.height).toBeLessThan(answer!.y)
    expect(answer!.x).toBeCloseTo(place!.x, 0)
    const bounds = await view.boundingBox()
    expect(answer!.x + answer!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
    expect(changes!.y).toBeGreaterThan(place!.y + place!.height)
    // 主ボタンと枠付きボタンは高さが違うので、上下の中央で比べる
    if (view === letter) expect(changes!.y + changes!.height / 2).toBeCloseTo(answer!.y + answer!.height / 2, 0)
  }
  await checkRows(bubble)
  await bubble.getByRole("button", { name: "ならびの確かめ 済み" }).click()
  await checkRows(letter)
  await letter.getByRole("button", { name: label }).click()
  const badge = letter.getByText(/^OK した/)
  await expect(badge).toBeVisible()
  const ticket = await letter.getByRole("button", { name: "チケット表示" }).boundingBox()
  expect((await badge.boundingBox())!.y).toBeGreaterThan(ticket!.y + ticket!.height)
})

test("確認を取り込む前に受けると、郵便に確かめた事が並び、［取り込んで完了にして OK］で OK 済みになり、AI が完了にすると閉じる", async ({
  page,
}) => {
  const { project, ticket, request, headers, bubble } = await askedWithReport(page, "おけ")
  await expect(bubble).toContainText("確かめた事")
  await expect(bubble).toContainText("単体テスト")
  await expect(bubble).toContainText("確かめていない事")
  await expect(bubble).toContainText("実機の画面")
  await expect(bubble.getByRole("button", { name: "閉じてOK" })).toHaveCount(0)
  await bubble.getByRole("button", { name: "取り込んで完了にして OK" }).click()
  await expect.poll(async () => (await stateOf(page, request))?.state).toBe("okayed")
  const lane = async () =>
    (await storedRecords<Ticket>(page.request, "@matomezu/taskboard:ticket")).find(t => t.id === ticket)?.lane
  expect(await lane()).not.toBe(project.doneLane)
  const completed = await aiPerform(
    page,
    { action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: ticket } },
    headers,
  )
  expect(completed.ok, JSON.stringify(completed)).toBe(true)
  await expect.poll(lane).toBe(project.doneLane)
  await expect.poll(async () => (await stateOf(page, request))?.state).toBe("closed")
})

test("［直しを頼む］で頼む文を送ると、クローズリクエストは取り下げになり、頼んだ文を持つ", async ({ page }) => {
  const { request, bubble } = await askedWithReport(page, "なおし")
  await bubble.getByRole("button", { name: "直しを頼む" }).click()
  await bubble.getByRole("textbox", { name: "直してほしい事" }).fill("名前の順に並べて")
  await bubble.getByRole("button", { name: "送る" }).click()
  await expect.poll(async () => (await stateOf(page, request))?.revise).toBe("名前の順に並べて")
  expect((await stateOf(page, request))?.state).toBe("withdrawn")
})

test("Git なしで確認を受けないときは、完了郵便が結果を1通だけ伝える", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  for (const change of [
    { kind: "git", git: "none" },
    { kind: "scene", scene: "review", review: "never", on: false, text: null },
  ]) {
    const saved = await userPerform(page, "@matomezu/workflow:save", { project: project.id, change })
    expect(saved.ok, JSON.stringify(saved)).toBe(true)
  }
  const { room, headers } = await joinParticipant(page, "まとめ", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-まとめ"],
    now: NOW,
  })
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: "議事録作成", lane: project.workingLane, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const ticket = (await fullIds(page, added.result)).ticket as string
  const report = "議事録の末尾に次回の議題を追加しました。"
  const done = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-complete",
      on: { record: ticket },
      args: { report },
    },
    headers,
  )
  expect(done.ok, JSON.stringify(done)).toBe(true)
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  const row = page.getByRole("region", { name: "郵便箱" }).getByRole("button", { name: /完了にしました.*議事録作成/ })
  await expect(row).toHaveCount(1)
  await row.click()
  const letters = page.getByRole("article").filter({ hasText: report })
  await expect(letters).toHaveCount(1)
  await expect(letters).toContainText("議事録作成")
  await expect(letters.getByRole("button", { name: "閉じてOK" })).toHaveCount(0)
  expect(await storedRecords(page.request, "@matomezu/base:close-request")).toHaveLength(0)
})
