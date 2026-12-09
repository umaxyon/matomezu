// クエスチョンの直しの頼み: 答えている途中で、鳥の道具で問いの選択肢に問うた AI 宛ての伝言かマークを付けると、帯が出て答えられなくなる（押せる・押せないの細かい所は question-view.test.tsx）。
// 問うた AI が頼みを読むと帯の文が「読みました」に変わり（まだ答えられない）、問いを直して直し終わったと告げるか、利用者が［頼むのをやめる］を押すと、答えられる形に戻る。選んでいた選択肢が直しで無くなれば、選び直すよう出す
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, fullIds, pageVersion } from "./helpers/ai"
import { noteText, pointOut, tellStand, writeNote } from "./helpers/note"
import { switchTool } from "./helpers/tool-picker"
import { openFirstBook, stagesUrl } from "./helpers/url"

const BANNER = "🐦 AI に直しを頼んでいます。直し終わるまで答えられません"
const SEEN = "🐦 AI が読みました。直し終わるまで答えられません"
const CHOICES = { pick: "one", options: [{ label: "左" }, { label: "右" }] }

test("選択肢に伝言を付けると答えられなくなり、AI が読むと帯の文が変わり、直して告げると戻って、無くなった選択肢を選び直すよう出す。マークでも頼め、［頼むのをやめる］で戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: {
      title: "配置の相談",
      questions: [
        { title: "配置", question: "一覧の列はどちらに？", choices: CHOICES },
        { title: "名前", question: "この物の名前は？" },
      ],
    },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, binder, pages } = (await fullIds(page, asked.result)) as {
    book: string
    binder: string
    pages: string[]
  }
  const opened = await aiPerform(page, { action: "@matomezu/base:answer-sheet-open", args: { book, binder } })
  expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true })
  const sheet = ((await fullIds(page, opened.result)) as { sheet: string }).sheet
  await page.goto(stagesUrl([{ book, page: pages[0]! }]))
  const right = page.getByRole("button", { name: /右/ })
  await right.click()
  await expect(right).toHaveAttribute("aria-pressed", "true")

  await writeNote(page, page.getByRole("button", { name: /左/ }), "箇条書きにして")
  await expect(page.getByText(BANNER)).toBeVisible()
  await expect(page.getByRole("button", { name: /左/ })).toBeDisabled()

  // 問うた AI が読むと、帯が「読みました」に変わり、まだ答えられない
  const read = await page.request.get(`/api/ai/books/${book}`, { headers: await joinedAiAuth() })
  const notes = (await fullIds(page, await read.json())).annotations as { id: string }[]
  const seen = await aiPerform(page, {
    action: "@matomezu/base:note-read",
    args: { note: notes[0]!.id },
    on: { page: pages[0] },
  })
  expect(seen, JSON.stringify(seen)).toMatchObject({ ok: true })
  await expect(page.getByText(SEEN)).toBeVisible()
  await expect(page.getByRole("button", { name: /左/ })).toBeDisabled()

  // 直しと、直し終わったと告げるのを、AI の入口で 1 回のバルクに
  const fixing = await page.request.post("/api/ai/perform", {
    headers: await joinedAiAuth(),
    data: {
      actions: [
        {
          action: "@matomezu/base:page-update",
          args: {
            fields: {
              question: "どちらに置きますか\n- 左\n- 奥",
              choices: { pick: "one", options: [{ label: "左" }, { label: "奥" }] },
            },
          },
          on: { page: pages[0] },
        },
        { action: "@matomezu/base:answer-sheet-fixed", args: {}, on: { record: sheet } },
      ],
      versions: { [pages[0]!]: await pageVersion(page, pages[0]!) },
    },
  })
  const fixed = await fixing.json()
  expect(fixed, JSON.stringify(fixed)).toMatchObject({ ok: true })
  await expect(page.getByText(SEEN)).toHaveCount(0)
  await expect(page.getByText("⚠ 選んでいた選択肢が無くなりました。選び直してください")).toBeVisible()
  await page.getByRole("button", { name: /奥/ }).click()
  await expect(page.getByRole("button", { name: /奥/ })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("⚠ 選んでいた選択肢が無くなりました。選び直してください")).toHaveCount(0)

  await pointOut(page, page.getByRole("button", { name: /左/ }))
  await expect(page.getByText(BANNER)).toBeVisible()
  await page.getByRole("button", { name: "頼むのをやめる" }).click()
  await expect(page.getByText(BANNER)).toHaveCount(0)
  await expect(page.getByRole("button", { name: /左/ })).toBeEnabled()
})

test("問いの文の字を鳥の道具で選ぶと伝言を付けられ、原文のその字の所に付いて、直しを頼んだことになる", async ({
  page,
}) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "相談", questions: [{ title: "名前", question: "前の行\\n名前は**どれ**にしますか" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, binder, pages } = (await fullIds(page, asked.result)) as {
    book: string
    binder: string
    pages: string[]
  }
  const opened = await aiPerform(page, { action: "@matomezu/base:answer-sheet-open", args: { book, binder } })
  expect(opened, JSON.stringify(opened)).toMatchObject({ ok: true })
  await page.goto(stagesUrl([{ book, page: pages[0]! }]))
  const word = page.locator("strong", { hasText: "どれ" })
  await expect(word).toBeVisible()
  await switchTool(page, "@matomezu/base:bird")
  const box = (await word.boundingBox())!
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("候補を選択肢に")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(page.getByText(BANNER)).toBeVisible()
  const data = (await (await page.request.get("/api/data")).json()) as {
    annotations: Record<string, { anchors: { field: string; start: number; end: number }[] }[]>
  }
  const [span] = data.annotations[pages[0]!]?.[0]?.anchors ?? []
  expect(span?.field).toBe("question")
  expect("前の行\\n名前は**どれ**にしますか".slice(span?.start, span?.end)).toBe("どれ")
})
