// クローズリクエスト: AI が今の作業（チケット）を閉じてよいか尋ねると、参加者リストのその AI の行の名前の横に封筒が点滅し、
// 押すと開く吹き出しの［閉じてOK］でチケットが完了のレーンへ動く。閉じると封筒は消え、郵便は見たことになる（しおりも消える）。
// 郵便の行き先はそのチケットで、吹き出しの行き先のボタンでチケットスクリーンが開く
import { expect, test } from "./fixtures"
import { aiPerform, fullIds, joinParticipant, userPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { addProject } from "./helpers/taskboard"
import { CONTROL_CENTER_URL, stagesUrl } from "./helpers/url"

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
  const saved = await userPerform(page, "@matomezu/workflow:workflow-save", {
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
  await userPerform(page, "@matomezu/workflow:workflow-save", {
    project: project.id,
    change: { kind: "git", git: "none" },
  })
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

async function askedWithReport(
  page: Parameters<typeof aiPerform>[0],
  name: string,
  review: "after" | "both" | "before" = "after",
  delivery?: { kind: "no-changes" } | { kind: "delivered"; target: string; evidence: string },
) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0) await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const saved = await userPerform(page, "@matomezu/workflow:workflow-save", {
    project: project.id,
    change: { kind: "git", git: "merge" },
  })
  expect(saved.ok, JSON.stringify(saved)).toBe(true)
  {
    const changed = await userPerform(page, "@matomezu/workflow:workflow-save", {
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
  if (review === "both" && !delivery) {
    const approval = await aiPerform(
      page,
      {
        action: "@matomezu/question:question-ask",
        args: {
          title: "変更の確認",
          review: { kind: "process", checked: "同じ郵便を2回送信", result: "受信箱には1通" },
          questions: [{ title: "重複の確認", question: "取り込んでよいですか？" }],
        },
      },
      headers,
    )
    expect(approval.ok, JSON.stringify(approval)).toBe(true)
    const { book, pages } = await fullIds(page, approval.result)
    await page.goto(stagesUrl([{ book: book as string, page: (pages as string[])[0] }]))
    await expect(page.getByText("受信箱には1通", { exact: false }).first()).toBeVisible()
    await page.getByText("取り込んでよい", { exact: true }).first().click()
    await page.getByRole("button", { name: "次へ" }).click()
    await page.getByRole("button", { name: "サブミット" }).click()
    await expect
      .poll(async () => (await storedRecords(page.request, "@matomezu/base:answer-receipt")).length)
      .toBeGreaterThan(0)
    await page.goto(CONTROL_CENTER_URL)
  }
  const asked = await aiPerform(
    page,
    {
      action: "@matomezu/base:close-request-open",
      args: {
        delivery,
        title: `${name}の確かめ 済み`,
        body:
          delivery?.kind === "no-changes"
            ? "Chrome と Edge の「PDF に保存」で横向きに保存できました。手順をチケットに記録しました。"
            : delivery
              ? "型チェックのエラーがなくなりました。"
              : "変更内容です",
        checked: [delivery?.kind === "no-changes" ? "保存した PDF の向き" : "単体テスト"],
        unchecked: ["実機の画面"],
      },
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
  const label = "閉じてOK"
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
  const textSize = (view: typeof bubble, text: string) =>
    view.getByText(text, { exact: true }).evaluate(el => {
      const { fontSize, lineHeight } = getComputedStyle(el)
      return { fontSize, lineHeight }
    })
  await checkRows(bubble)
  // 吹き出しには本文が無いので、確かめた事・確かめていない事は題と同じ字の大きさ
  const titleSize = await textSize(bubble, "ならびの確かめ 済み")
  for (const text of ["確かめた事", "実機の画面"])
    expect((await textSize(bubble, text)).fontSize, text).toBe(titleSize.fontSize)
  await bubble.getByRole("button", { name: "ならびの確かめ 済み" }).click()
  await checkRows(letter)
  // 確かめた事・確かめていない事は、本文の続きとして同じ字の大きさと行の高さで読める
  const bodySize = await textSize(letter, "変更内容です")
  for (const text of ["確かめた事", "単体テスト", "確かめていない事", "実機の画面"])
    expect(await textSize(letter, text), text).toEqual(bodySize)
  await letter.getByRole("button", { name: label }).click()
  await expect(letter.getByRole("button", { name: label })).toHaveCount(0)
})

test("取り込み後の報告を読んで閉じるとチケットが完了する", async ({ page }) => {
  const { project, ticket, request, bubble } = await askedWithReport(page, "おけ")
  await expect(bubble).toContainText("単体テスト")
  await expect(bubble).toContainText("実機の画面")
  await bubble.getByRole("button", { name: "閉じてOK" }).click()
  await expect
    .poll(
      async () =>
        (await storedRecords<Ticket>(page.request, "@matomezu/taskboard:ticket")).find(t => t.id === ticket)?.lane,
    )
    .toBe(project.doneLane)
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
    const saved = await userPerform(page, "@matomezu/workflow:workflow-save", { project: project.id, change })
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

for (const [name, timing, delivery] of [
  ["変更なし", "before", { kind: "no-changes" }],
  ["取り込み済み", "both", { kind: "delivered", target: "main", evidence: "履歴に abc123" }],
] as const) {
  test(`${name}の結果を郵便で確認し、取り込みの質問なしに閉じる`, async ({ page }) => {
    const room = delivery.kind === "no-changes" ? "印刷" : "型チェック"
    const { bubble, request } = await askedWithReport(page, room, timing, delivery)
    await bubble.getByRole("button", { name: `${name} · ${room}の確かめ 済み` }).click()
    const letter = page.getByRole("article").filter({ hasText: name })
    await expect(letter).toContainText(delivery.kind === "no-changes" ? "横向きに保存" : "エラーがなくなりました")
    if (delivery.kind === "delivered") await expect(letter).toContainText("main — 履歴に abc123")
    const revise = letter.getByRole("button", { name: "直しを頼む" })
    await expect(revise).toBeVisible()
    await expect(revise).toHaveCSS("font-family", /^"?Noto Sans JP"?, system-ui/)
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    expect(await revise.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await letter.getByRole("button", { name: "閉じてOK" }).click()
    await expect.poll(async () => (await stateOf(page, request))?.state).toBe("closed")
  })
}
