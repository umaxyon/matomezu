// クエスチョンの相談: 答えている途中で、鳥ツールで問いの選択肢に問うた AI 宛ての伝言かマークを付けると、帯が出て答えられなくなる（押せる・押せないの細かい所は question-view.test.tsx）。
// 問うた AI が相談を読むと帯の文が「読みました」に変わり（まだ答えられない）、問いを直して答えると答えが問いの上に並ぶ。続きはコンソールでと添えれば帯が残り、［答えに戻る］か［頼むのをやめる］を押すと、答えられる形に戻る。選んでいた選択肢が直しで無くなれば、選び直すよう出す。話している伝言を再送すると、また答えを待つ
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, fullIds, pageVersion } from "./helpers/ai"
import { noteStand, noteText, pointOut, tellStand, writeNote } from "./helpers/note"
import { switchTool } from "./helpers/tool-picker"
import { openFirstBook, stagesUrl } from "./helpers/url"

const BANNER = "🐦 AI に相談しています。AI が答えるまで答えられません"
const SEEN = "🐦 AI が読みました。AI が答えるまで答えられません"
const TALKING = "🐦 AI とコンソールで話しています。終わるまで答えられません"
const CHOICES = { pick: "one", options: [{ label: "左" }, { label: "右" }] }

test("選択肢に伝言を付けると答えられなくなり、AI が読むと帯の文が変わり、直して答えると答えが並び、コンソールでと添えれば［答えに戻る］で戻って、無くなった選択肢を選び直すよう出す。マークでも頼め、［頼むのをやめる］で戻る", async ({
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
  const { book, pages } = (await fullIds(page, asked.result)) as {
    book: string
    binder: string
    pages: string[]
  }
  const sheet = ((await fullIds(page, asked.result)) as { sheet: string }).sheet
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

  // 直しと、相談への答え（続きはコンソールで）を、エンドポイント(MCP)で 1 回のバルクに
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
        {
          action: "@matomezu/base:answer-sheet-consult-answer",
          args: { answers: [{ note: notes[0]!.id, text: "奥にしました", continueIn: "aiUi" }] },
          on: { record: sheet },
        },
      ],
      versions: { [pages[0]!]: await pageVersion(page, pages[0]!) },
    },
  })
  const fixed = await fixing.json()
  expect(fixed, JSON.stringify(fixed)).toMatchObject({ ok: true })
  await expect(page.getByText(SEEN)).toHaveCount(0)
  await expect(page.getByText(TALKING)).toBeVisible()
  await expect(page.getByText("奥にしました")).toBeVisible()
  await expect(page.getByText("💬 続きはコンソールで話しましょう")).toBeVisible()
  await expect(page.getByRole("button", { name: /奥/ })).toBeDisabled()
  await page.getByRole("button", { name: "答えに戻る" }).click()
  await expect(page.getByText(TALKING)).toHaveCount(0)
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

test("コンソールで話している伝言を開いて文を直し、再送すると、また AI の答えを待ち、AI が答えると答えられる形に戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "相談", questions: [{ title: "配置", question: "列はどちらに？", choices: CHOICES }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages, sheet } = (await fullIds(page, asked.result)) as { book: string; pages: string[]; sheet: string }
  await page.goto(stagesUrl([{ book, page: pages[0]! }]))
  const left = page.getByRole("button", { name: /左/ })
  await writeNote(page, left, "箇条書きにして", undefined, true)
  await expect(page.getByText(BANNER)).toBeVisible()
  const res = await page.request.get(`/api/ai/books/${book}`, { headers: await joinedAiAuth() })
  const [note] = (await fullIds(page, await res.json())).annotations as { id: string }[]
  const read = async () => {
    const done = await aiPerform(page, {
      action: "@matomezu/base:note-read",
      args: { note: note!.id },
      on: { page: pages[0] },
    })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
    await expect(page.getByText(SEEN)).toBeVisible()
  }
  const answer = async (reply: { text: string; continueIn?: "aiUi" }) => {
    const done = await aiPerform(page, {
      action: "@matomezu/base:answer-sheet-consult-answer",
      args: { answers: [{ note: note!.id, ...reply }] },
      on: { record: sheet },
    })
    expect(done, JSON.stringify(done)).toMatchObject({ ok: true })
  }
  await read()
  await answer({ text: "話しましょう", continueIn: "aiUi" })
  await expect(page.getByText(TALKING)).toBeVisible()

  await page.getByRole("button", { name: "伝言を開く" }).click()
  await noteText(noteStand(page)).fill("表にして")
  await noteStand(page).getByRole("button", { name: "再送" }).click()
  await expect(page.getByText(BANNER)).toBeVisible()
  await read()
  await answer({ text: "表にしました" })
  await expect(page.getByText(SEEN)).toHaveCount(0)
  await expect(page.getByText(TALKING)).toHaveCount(0)
  await expect(page.getByText("表にしました")).toBeVisible()
  await expect(left).toBeEnabled()
})

test("問いの文の字を鳥ツールで選ぶと伝言を付けられ、原文のその字の所に付いて、相談したことになる", async ({ page }) => {
  await openFirstBook(page)
  const asked = await aiPerform(page, {
    action: "@matomezu/question:question-ask",
    args: { title: "相談", questions: [{ title: "名前", question: "前の行\\n名前は**どれ**にしますか" }] },
  })
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as {
    book: string
    binder: string
    pages: string[]
  }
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
