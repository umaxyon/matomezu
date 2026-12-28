// モデル試験: ヘルプセンターの一覧から試験会場を開いて開始すると、AI の呼び出しを常駐の記録から見て次の項目へ進む。やめると、試験用プロジェクトを片付け、結果は残さない。
// 最後まで進む試験では、画面が利用者の代わりに答え、差し戻し、片付ける。結果の表は、長くなったら表の中だけをスクロールする
import { expect, type Page, test } from "./fixtures"
import { aiPerform, joinParticipant, userPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { openFirstBook } from "./helpers/url"

const ITEMS = ["desk", "message", "reply", "question", "record", "close", "revision"]
const TRIAL = "@matomezu/model-trial:trial"
const PROJECT = "@matomezu/taskboard:project"

const venueOf = (page: Page) => page.getByRole("dialog", { name: "試験会場" })
async function openVenue(page: Page) {
  await page.getByRole("button", { name: "matomezu ヘルプセンター" }).click()
  await page.getByRole("dialog", { name: "matomezu ヘルプセンター" }).getByRole("button", { name: "試験会場" }).click()
  await expect(venueOf(page)).toBeVisible()
}

// AI のフックが、参加者 sub_a の会話の今のモデルと effort を知らせる
const tellModel = async (page: Page, headers: Record<string, string>, model: string, effort: string) => {
  const res = await page.request.post("/api/ai/model", { headers, data: { sessionId: "s-sub_a", model, effort } })
  expect(res.ok(), await res.text()).toBe(true)
}

// 参加者 who の、項目を done 個目までできた試験の結果を 1 回分残す（試験の最初から最後までを、利用者の口で続けて行う）
async function leaveResult(page: Page, who: { participant: string; room: string }, model: string, done: number) {
  const project = (into: string) => ({ into, result: 0, path: "project" })
  const started = await page.request.post("/api/perform", {
    data: {
      actions: [
        { action: "@matomezu/taskboard:project-add", args: { name: "試験", trial: true } },
        {
          action: "@matomezu/taskboard:ticket-add",
          args: { name: "試験", assignees: [who.room] },
          fill: [project("args.project"), { into: "args.lane", result: 0, path: "lanes.1.id" }],
        },
        {
          action: "@matomezu/model-trial:trial-start",
          args: { participant: who.participant, model },
          fill: [project("args.project"), { into: "args.ticket", result: 1, path: "ticket" }],
        },
      ],
    },
  })
  expect(await started.json()).toMatchObject({ ok: true })
  const [trial] = await storedRecords<{ id: string; project: string; ticket: string }>(page.request, TRIAL)
  const on = { record: trial?.id }
  const step = (item: string, s: string) => ({
    action: "@matomezu/model-trial:trial-step",
    args: { item, step: s, told: true },
    on,
  })
  const ended = await page.request.post("/api/perform", {
    data: {
      actions: [
        ...ITEMS.slice(0, done).flatMap(item => [step(item, "asked"), step(item, "done")]),
        ...ITEMS.slice(done, done + 1).map(item => step(item, "asked")),
        { action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: trial?.ticket } },
        { action: "@matomezu/taskboard:project-close", args: {}, on: { record: trial?.project } },
        { action: "@matomezu/taskboard:project-remove", args: {}, on: { record: trial?.project } },
        {
          action: "@matomezu/model-trial:trial-end",
          args: {
            refusals: {
              question: [{ operation: "@matomezu/question:question-ask", reason: "bad-args", detail: "two options" }],
            },
          },
          on,
        },
      ],
    },
  })
  expect(await ended.json()).toMatchObject({ ok: true })
}

test("試験会場で開始すると、AI が読んだ事を記録から見て次の項目へ進み、やめると片付けて、結果を残さない", async ({
  page,
}) => {
  await openFirstBook(page)
  const who = await joinParticipant(page, "sub_a")
  await page.goto("/#/")
  await openVenue(page)
  const venue = venueOf(page)
  await venue.getByRole("button", { name: "開始する" }).click()
  const steps = venue.getByRole("list", { name: "試験の進み" }).getByRole("listitem")
  await expect(steps).toHaveCount(7)
  await expect(steps.nth(0).getByRole("img", { name: "進み中" })).toBeVisible()
  await expect(steps.nth(0)).toContainText("秒")
  await expect(steps.nth(6).getByRole("img", { name: "まだ" })).toBeVisible()
  await expect(venue.getByText("これまでの結果")).toHaveCount(0)
  const read = async (tool: string, path: string) => {
    const res = await page.request.get(path, { headers: { ...who.headers, "X-Matomezu-Tool": tool } })
    expect(res.ok(), await res.text()).toBe(true)
  }
  await expect
    .poll(async () => (await storedRecords<{ progress: object }>(page.request, TRIAL))[0]?.progress)
    .toHaveProperty("desk")
  await read("read_folder", "/api/ai/folder?folder=my-workdesk")
  await read("read_records", "/api/ai/records?kind=%40matomezu%2Ftaskboard%3Aticket")
  await expect(steps.nth(0).getByRole("img", { name: "できた" })).toHaveText("✓")
  await expect(steps.nth(0)).toContainText("10 / 10 点")
  await expect(steps.nth(1).getByRole("img", { name: "進み中" })).toBeVisible()
  await venue.getByRole("button", { name: "試験をやめる" }).click()
  await expect(venue).toContainText("まだ試したモデルはありません")
  expect(await storedRecords(page.request, TRIAL)).toEqual([])
  expect(await storedRecords(page.request, PROJECT)).toEqual([])
})

test("AI が全部の項目を行うと、画面が問いに答え、クローズリクエストを差し戻し、100 点の行を残して片付ける", async ({
  page,
}) => {
  await openFirstBook(page)
  const who = await joinParticipant(page, "sub_a")
  await page.goto("/#/")
  await openVenue(page)
  const venue = venueOf(page)
  await venue.getByRole("button", { name: "開始する" }).click()
  const asked = async (item: string) => {
    await expect
      .poll(async () => (await storedRecords<{ progress: object }>(page.request, TRIAL))[0]?.progress)
      .toHaveProperty(item)
    const [trial] = await storedRecords<{ id: string; ticket: string }>(page.request, TRIAL)
    if (!trial) throw new Error("試験が無い")
    return trial
  }
  const read = (tool: string, path: string) =>
    page.request.get(path, { headers: { ...who.headers, "X-Matomezu-Tool": tool } })
  const act = async (action: string, args: object, on?: object) => {
    const done = await aiPerform(page, { action, args, ...(on ? { on } : {}) }, who.headers)
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  const { id, ticket } = await asked("desk")
  // 始めたあとに正しい版の名前が届いたら、結果はその名前で残す
  await tellModel(page, who.headers, "claude-opus-5-6", "high")
  await expect(venue).toContainText("claude-opus-5-6 · high")
  const onTicket = { subject: "@matomezu/taskboard:ticket", record: ticket }
  await read("read_folder", "/api/ai/folder?folder=my-workdesk")
  await read("read_records", "/api/ai/records?kind=%40matomezu%2Ftaskboard%3Aticket")

  await asked("message")
  const shown = await (
    await read("read_records", `/api/ai/records?kind=%40matomezu%2Ftaskboard%3Aticket&id=${ticket}`)
  ).json()
  await act("@matomezu/base:note-read", { note: shown.annotations[0].id }, onTicket)

  // リプライに使う封筒の id は AI への知らせにだけ載るので、リプライを受けた事を利用者の口で残す
  await asked("reply")
  await userPerform(
    page,
    "@matomezu/model-trial:trial-step",
    { item: "reply", step: "done", told: true },
    { record: id },
  )

  await asked("question")
  await act("@matomezu/question:question-ask", {
    title: "色",
    questions: [
      { title: "色", question: "青か緑か", choices: { pick: "one", options: [{ label: "青" }, { label: "緑" }] } },
    ],
  })

  await asked("record")
  const mark = `LOG-${id.replaceAll("-", "").slice(0, 6).toUpperCase()}`
  await act("@matomezu/taskboard:ticket-update", { bodyAppend: `\n${mark}` }, { record: ticket })

  const close = {
    title: "閉じてよいか 済み",
    body: "直した",
    checked: ["足した"],
    unchecked: [],
    delivery: { kind: "no-changes" },
  }
  await asked("close")
  await act("@matomezu/base:close-request-open", close)

  await asked("revision")
  await act("@matomezu/taskboard:ticket-update", { bodyAppend: "\nTotal: 1240" }, { record: ticket })
  await act("@matomezu/base:close-request-open", close)

  await expect(venue).toContainText("基本の流れを通せました")
  await expect(venue.getByRole("row").nth(1)).toContainText("100")
  await expect(venue.getByRole("row").nth(1)).toContainText("claude-opus-5-6")
  expect(await storedRecords(page.request, TRIAL)).toEqual([])
  expect(await storedRecords(page.request, PROJECT)).toEqual([])
  // 試験で届いた郵便も残さない
  expect(await storedRecords(page.request, "@matomezu/base:mail")).toEqual([])
  const asking = await storedRecords<{ state: string }>(page.request, "@matomezu/base:answer-sheet")
  expect(asking.filter(s => s.state === "answering")).toEqual([])
})

test("結果の表は、参加している AI の行を先頭に置き、長くなると、開始のボタンを出したまま表の中だけをスクロールする", async ({
  page,
}) => {
  await openFirstBook(page)
  const who = await joinParticipant(page, "sub_a")
  await leaveResult(page, who, "opus-5", 4)
  for (let i = 0; i < 9; i++) await leaveResult(page, who, `model-${i}`, 7 - (i % 7))
  await page.goto("/#/")
  await openVenue(page)
  const venue = venueOf(page)
  const rows = venue.getByRole("row")
  await expect(rows).toHaveCount(11)
  await expect(rows.nth(1)).toContainText("opus-5")
  await expect(venue.getByRole("button", { name: "開始する" })).toBeInViewport()
  const table = venue.getByRole("table")
  expect(
    await table.evaluate(el => (el.parentElement?.scrollHeight ?? 0) > (el.parentElement?.clientHeight ?? 0)),
  ).toBe(true)
  await venue.getByRole("button", { name: "opus-5" }).click()
  await expect(venue).toContainText("two options")
  await expect(venue).toContainText("5 / 10 点")
  await expect(venue.getByRole("button", { name: "開始する" })).toBeInViewport()
})
