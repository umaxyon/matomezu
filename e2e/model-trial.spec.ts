// モデル試験: 使い方のツアーの一覧から試験会場を開いて開始すると、AI の呼び出しを常駐の記録から見て次の項目へ進む。やめると、試験用プロジェクトを片付けて結果の行を開く。
// 結果の表は、長くなったら表の中だけをスクロールする
import { expect, type Page, test } from "./fixtures"
import { joinParticipant } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { openFirstBook } from "./helpers/url"

const ITEMS = ["desk", "message", "reply", "question", "record", "close", "revision"]
const TRIAL = "@matomezu/model-trial:trial"
const PROJECT = "@matomezu/taskboard:project"

const venueOf = (page: Page) => page.getByRole("dialog", { name: "試験会場" })
async function openVenue(page: Page) {
  await page.getByRole("button", { name: "使い方のツアー" }).click()
  await page.getByRole("dialog", { name: "使い方のツアー" }).getByRole("button", { name: "試験会場" }).click()
  await expect(venueOf(page)).toBeVisible()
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

test("試験会場で開始すると、AI が読んだ事を記録から見て次の項目へ進み、やめると片付けて、その AI の行を開く", async ({
  page,
}) => {
  await openFirstBook(page)
  const who = await joinParticipant(page, "sub_a")
  await page.goto("/#/")
  await openVenue(page)
  const venue = venueOf(page)
  await venue.getByRole("button", { name: "開始する" }).click()
  await expect(venue).toContainText("試験中（1 / 7）: 作業机とチケットを読む")
  const read = async (tool: string, path: string) => {
    const res = await page.request.get(path, { headers: { ...who.headers, "X-Matomezu-Tool": tool } })
    expect(res.ok(), await res.text()).toBe(true)
  }
  await expect
    .poll(async () => (await storedRecords<{ progress: object }>(page.request, TRIAL))[0]?.progress)
    .toHaveProperty("desk")
  await read("read_folder", "/api/ai/folder?folder=my-workdesk")
  await read("read_records", "/api/ai/records?kind=%40matomezu%2Ftaskboard%3Aticket")
  await expect(venue).toContainText("試験中（2 / 7）: 伝言に答える")
  await venue.getByRole("button", { name: "試験をやめる" }).click()
  await expect(venue).toContainText("あなたが試験をやめました")
  expect(await storedRecords(page.request, TRIAL)).toEqual([])
  expect(await storedRecords(page.request, PROJECT)).toEqual([])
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
