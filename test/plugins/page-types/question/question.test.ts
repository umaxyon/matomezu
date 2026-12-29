// クエスチョン（@matomezu/question）: question-ask が AI のワーカーブックにクエスチョンを作り、同じバルクで図のページ・アンサーシート・郵便を並べられる。
// 答えの形（選んだ選択肢の id と書いた文）と、AI に送るときに選択肢の文を添えること。ページのフィールドの受け方
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../../web/src/core/actor"
import { findBinder, findPage, NO_BINDER, NO_PAGE } from "../../../../web/src/core/book"
import { type BulkAction, performBulk } from "../../../../web/src/core/bulk"
import { HOME_ID } from "../../../../web/src/core/folders"
import { bookOf } from "../../../../web/src/core/folders-books"
import { withChanges } from "../../../../web/src/core/folders-changes"
import { type PerformedIn, performIn, type World } from "../../../../web/src/core/perform-world"
import type { ItemPage } from "../../../../web/src/core/placed"
import { sourceOf } from "../../../../web/src/core/record-source"
import { withCounters, withRecords } from "../../../../web/src/core/records"
import { aiCatalog } from "../../../../web/src/engine/ai-catalog"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { ANSWER_SHEET, type AnswerSheet } from "../../../../web/src/plugins/base/answer-sheet"
import { MAX_CALLOUT_TEXT_LENGTH, MAX_CALLOUT_TITLE_LENGTH } from "../../../../web/src/plugins/base/callouts"
import { MAIL } from "../../../../web/src/plugins/base/mail"
import { myWorkdeskIn } from "../../../../web/src/plugins/base/participant/my-workdesk"
import { MAX_SNIPPET_LENGTH, MAX_SNIPPETS } from "../../../../web/src/plugins/base/snippets"
import { MAX_QUESTIONS } from "../../../../web/src/plugins/page-types/question/ask"
import {
  CHOICES,
  MAX_CHOICE_DESCRIPTION_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_QUESTION_TITLE_LENGTH,
} from "../../../../web/src/plugins/page-types/question/fields"
import {
  calloutsOf,
  detailOf,
  FIGURE_BOTTOM_MARGIN,
  figureScrapOf,
  QUESTION as QUESTION_TYPE,
  SCRAP_BOX,
  scrapOf,
  snippetsOf,
  tourOf,
} from "../../../../web/src/plugins/page-types/question/question"
import { assemble } from "../../../../web/src/store/plugin"
import { yardWorld } from "../../../backyard"
import { CORE_CATALOG, sequence, unmarked } from "../../../support"

const QUESTION = "@matomezu/question:question"
const ASK = "@matomezu/question:question-ask"
const CTX = { catalog: CORE_CATALOG, controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" as const }

type Done = PerformedIn & { result?: Record<string, unknown>; payloads?: unknown }

// worker-books にワークルーム r1 のワーカーブック b1 が在る状態に、利用者がワークルームを足し（ワーカーブックはまだ無い）、行う口を添えた物
function world() {
  let w: World = yardWorld()
  const ids = sequence("n")
  const apply = (done: PerformedIn) => {
    if (done.ok)
      w = {
        ...w,
        ...(done.changes ? withChanges(w, done.changes) : {}),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        ...(done.annotations ? { annotations: { ...w.annotations, ...done.annotations } } : {}),
        counters: withCounters(w.counters, done.counters),
      }
    return done
  }
  const ctx = (actor: Actor) => ({
    ...CTX,
    newId: ids,
    now: "2026-11-30T00:00:00.000Z",
    today: "2026-11-30",
    actor,
  })
  const act = (
    actor: Actor,
    action: string,
    args: unknown,
    on?: { record: string } | { book: string } | { page: string },
  ) => apply(performIn(w, action, args, on, ctx(actor))) as Done
  const bulk = (actor: Actor, steps: readonly Omit<BulkAction, "newId" | "now" | "today">[]) => {
    const done = performBulk(
      w,
      steps.map(s => ({ ...s, newId: ids, now: "2026-11-30T00:00:00.000Z", today: "2026-11-30" })),
      { ...CTX, actor },
    )
    if (done.ok) apply(done as unknown as PerformedIn)
    return done
  }
  const room = act(USER, "@matomezu/base:workroom-add", { name: "桜", bird: "@matomezu/base:bird-kind-inko" }).result
    ?.workroom as string
  const ai: Actor = { kind: "ai", workroom: { id: room } }
  // ワーカーブック b1 を持つワークルーム r1 も在る（問うとシートを開き、クエスチョン郵便の送り手に名前を引く）
  const rooms = (w.records["@matomezu/base:workroom"] ?? {}) as Record<string, Record<string, unknown>>
  w = {
    ...w,
    records: {
      ...w.records,
      "@matomezu/base:workroom": { ...rooms, r1: { ...rooms[room], id: "r1", name: "梅" } },
    },
  }
  const book = (id: string) => {
    const found = bookOf(w, id)
    if (!found) throw new Error(`no book ${id}`)
    return found
  }
  // 問うとシートが開き、問うた AI もクエスチョンのページを直せないので、直す前に取り下げる
  const withdraw = (actor: Actor, asked: { sheet: string }) =>
    act(actor, "@matomezu/base:answer-sheet-withdraw", {}, { record: asked.sheet })
  const sheet = (id: string) => w.records[ANSWER_SHEET.id]?.[id] as AnswerSheet
  return { act, bulk, ai, room, book, sheet, withdraw, records: () => w.records, annotations: () => w.annotations }
}

const ONE = {
  title: "配置",
  question: "一覧の列はどちらに？",
  choices: { pick: "one", options: [{ label: "左" }, { label: "右", recommended: true }] },
}
const NAME = { title: "名前", question: "この物の名前は？" }

test("図のページ・question-ask を 1 回のバルクで並べると、ワーカーブックが無ければ一緒に作り、図を映すクエスチョンにシートが開き、クエスチョン郵便が届く", () => {
  const { bulk, ai, book, sheet, records } = world()
  const done = bulk(ai, [
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "図" } },
    {
      action: ASK,
      args: {
        title: "相談",
        questions: [{ ...ONE, scrap: { page: "x", area: { x: 0, y: 0, w: 200, h: 100 } } }, NAME],
      },
      fill: [{ into: "args.questions.0.scrap.page", result: 0, path: "page" }],
    },
  ])
  if (!done.ok) throw new Error(`${done.reason} at ${done.at}: ${JSON.stringify(done)}`)
  const [figure, asked] = done.results as [
    { page: string; book: string },
    { book: string; binder: string; pages: string[]; sheet: string },
  ]
  const opened = { sheet: asked.sheet }
  expect(asked.book).toBe(figure.book)
  const b = book(asked.book)
  const binder = findBinder(b, asked.binder)
  if (binder === NO_BINDER) throw new Error("no binder")
  expect(binder).toMatchObject({ title: "相談", pageType: QUESTION })
  expect(binder.lineup.map(p => p.id)).toEqual(asked.pages)
  const first = findPage(b, asked.pages[0] as string)
  if (first === NO_PAGE) throw new Error("no page")
  expect(first.page).toMatchObject({ title: "配置", question: "一覧の列はどちらに？", choices: { pick: "one" } })
  expect(first.page.items).toEqual([
    expect.objectContaining({
      item: "@matomezu/scrap:shape-scrap-box",
      props: expect.objectContaining({ page: figure.page }),
    }),
  ])
  expect(sheet(opened.sheet)).toMatchObject({ book: asked.book, binder: asked.binder, state: "answering" })
  // 問うと、同じ書き込みでシートが開き、クエスチョンの最初のページを指すクエスチョン郵便が 1 通届く
  expect(Object.values(records()[MAIL.id] ?? {})).toEqual([
    expect.objectContaining({
      mail: "@matomezu/base:question-mail",
      to: { book: asked.book, page: asked.pages[0] },
      props: { sheet: opened.sheet, title: "相談" },
    }),
  ])
})

test("可変ページの図の範囲は、中身をずらす前の位置で持つ。ずらしたあとの位置（read_page の位置）で渡して元のページからはみ出せば、渡せる範囲とずらした量を添えて断る", () => {
  const { bulk, ai, book } = world()
  // 左・上へも伸びる可変ページに形を置くと、中身は紙 1 枚分（A4 横 1123×794）右下へずれる
  const ask = (area: { x: number; y: number; w: number; h: number }) =>
    bulk(ai, [
      {
        action: "@matomezu/base:worker-page-add",
        args: { type: "@matomezu/drawing:drawing", title: "図", grows: "all" },
      },
      {
        action: "@matomezu/paper:item-place",
        args: { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
        fill: [{ into: "on.page", result: 0, path: "page" }],
      },
      {
        action: ASK,
        args: { title: "相談", questions: [{ ...NAME, scrap: { page: "x", area } }] },
        fill: [{ into: "args.questions.0.scrap.page", result: 0, path: "page" }],
      },
    ])
  const refused = ask({ x: 1163, y: 834, w: 200, h: 100 })
  expect(refused).toMatchObject({ ok: false, at: 2 })
  expect(JSON.stringify(refused)).toContain("its contents were shifted by 1123,794")
  const done = ask({ x: 40, y: 40, w: 200, h: 100 })
  if (!done.ok) throw new Error(JSON.stringify(done))
  const asked = done.results[2] as { book: string; pages: string[] }
  const found = findPage(book(asked.book), asked.pages[0] as string)
  if (found === NO_PAGE) throw new Error("no page")
  expect(found.page.items?.[0]?.props).toMatchObject({ area: { x: 40, y: 40, w: 200, h: 100 } })
})

test("図の大きさ（範囲 × 倍率）が 1360×1020 を超えれば、聞きたい所だけ切り抜くよう断る", () => {
  const { bulk, ai } = world()
  const ask = (scrap: { area: { x: number; y: number; w: number; h: number }; scale?: number }) =>
    bulk(ai, [
      {
        action: "@matomezu/base:worker-page-add",
        args: { type: "@matomezu/drawing:drawing", title: "図", grows: "right" },
      },
      {
        action: ASK,
        args: { title: "相談", questions: [{ ...NAME, scrap: { page: "x", ...scrap } }] },
        fill: [{ into: "args.questions.0.scrap.page", result: 0, path: "page" }],
      },
    ])
  expect(ask({ area: { x: 0, y: 0, w: 1000, h: 500 }, scale: 1.5 })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("must be at most 1360x1020"),
  })
  expect(ask({ area: { x: 0, y: 0, w: 1000, h: 500 } }).ok).toBe(true)
})

test("図の元のページが、そのワーカーブックに無ければ断る（在るブックのページでも）", () => {
  const { act, ai } = world()
  const other: Actor = { kind: "ai", workroom: { id: "r1" } }
  const elsewhere = act(other, "@matomezu/base:worker-page-add", { type: "@matomezu/drawing:drawing", title: "別" })
  expect(elsewhere.ok).toBe(true)
  for (const page of [(elsewhere.result as { page: string }).page, "nowhere"])
    expect(
      act(ai, ASK, {
        title: "相談",
        questions: [{ ...NAME, scrap: { page, area: { x: 0, y: 0, w: 200, h: 100 } } }],
      }),
    ).toMatchObject({ ok: false, detail: expect.stringContaining("is not a page of that worker book") })
})

test("ワーカーブックが在れば、その最後にクエスチョンを足す。問いは 5 つまで", () => {
  const { act } = world()
  const r1: Actor = { kind: "ai", workroom: { id: "r1" } }
  const done = act(r1, ASK, { title: "相談", questions: [NAME] })
  expect(done).toMatchObject({ ok: true, result: { book: "b1" } })
  const many = Array.from({ length: MAX_QUESTIONS + 1 }, (_, i) => ({ ...NAME, title: `問い ${i}` }))
  expect(act(r1, ASK, { title: "多い", questions: many }).ok).toBe(false)
})

test("答えは選んだ選択肢の id と書いた文。消えた選択肢・択一で 2 つ・選択肢の無い問いへの選択は断り、答えの無い問いのまま送れる。AI には選択肢の文を添えて届く", () => {
  const { act, ai, book } = world()
  const asked = act(ai, ASK, { title: "相談", questions: [ONE, NAME] }).result as {
    book: string
    binder: string
    pages: [string, string]
    sheet: string
  }
  const id = asked.sheet
  const found = findPage(book(asked.book), asked.pages[0])
  if (found === NO_PAGE) throw new Error("no page")
  const [left, right] = (found.page as unknown as { choices: { options: { id: string }[] } }).choices.options as [
    { id: string },
    { id: string },
  ]
  const answer = (page: string, value: unknown) =>
    act(USER, "@matomezu/base:answer-sheet-answer", { book: asked.book, page, answer: value }, { record: id })
  expect(answer(asked.pages[0], { chosen: [left.id, right.id] }).ok).toBe(false)
  expect(answer(asked.pages[0], { chosen: ["gone"] }).ok).toBe(false)
  expect(answer(asked.pages[1], { chosen: [left.id] }).ok).toBe(false)
  expect(answer(asked.pages[0], { chosen: [right.id], text: "右がよい" }).ok).toBe(true)
  const sent = act(USER, "@matomezu/base:answer-sheet-settle", { sheet: id, book: asked.book, outcome: "submitted" })
  expect(sent.ok).toBe(true)
  expect(JSON.stringify(sent.payloads)).toContain(
    JSON.stringify(JSON.stringify({ chosen: [{ id: right.id, label: "右" }], text: "右がよい" })).slice(1, -1),
  )
})

test("答えに画像（アセットの id）を 3 枚まで添えられる。4 枚・同じ画像 2 度・id の形でない物は断る。AI には答えの外の images で届く", () => {
  const { act, ai } = world()
  const asked = act(ai, ASK, { title: "相談", questions: [NAME] }).result as {
    book: string
    binder: string
    pages: [string]
    sheet: string
  }
  const id = asked.sheet
  const answer = (value: unknown) =>
    act(
      USER,
      "@matomezu/base:answer-sheet-answer",
      { book: asked.book, page: asked.pages[0], answer: value },
      { record: id },
    )
  const img = (c: string) => c.repeat(64)
  expect(answer({ images: [img("a"), img("b"), img("c"), img("d")] }).ok).toBe(false)
  expect(answer({ images: [img("a"), img("a")] }).ok).toBe(false)
  expect(answer({ images: ["x"] }).ok).toBe(false)
  expect(answer({ images: [img("a"), img("b"), img("c")] }).ok).toBe(true)
  const sent = act(USER, "@matomezu/base:answer-sheet-settle", { sheet: id, book: asked.book, outcome: "submitted" })
  expect(sent.ok).toBe(true)
  const text = unmarked((sent.payloads as { text: string }[])[0]?.text ?? "")
  expect(text).toContain(`"answer":{},"images":["${img("a")}","${img("b")}","${img("c")}"]`)
})

test("クエスチョンのページは page-add では AI も作れず（作るのは question-ask）、AI は page-update で質問文と選択肢を直せる（選択肢には新しい id が振られる）", () => {
  const { act, ai, book, withdraw } = world()
  const asked = act(ai, ASK, { title: "相談", questions: [ONE] }).result as {
    book: string
    binder: string
    pages: [string]
    sheet: string
  }
  withdraw(ai, asked)
  const added = act(
    ai,
    "@matomezu/base:page-add",
    { type: QUESTION, fields: { question: "?" }, into: { binder: asked.binder } },
    { book: asked.book },
  )
  expect(added.ok).toBe(false)
  // ページを作るほかのアクション（ワーカーブック・ブックの最初のページ）も、page-add をアクションデリゲートで行うので作れず、AI にそう言う
  const page = { type: QUESTION, title: "問い", fields: { question: "?" }, into: { newBinder: "相談" } }
  const notAllowed = { ok: false, detail: expect.stringContaining("page-add is not allowed here") }
  expect(act(ai, "@matomezu/base:worker-page-add", page)).toMatchObject(notAllowed)
  expect(act(ai, "@matomezu/base:book-create", { title: "ブック", into: HOME_ID, page })).toMatchObject(notAllowed)
  expect(act(ai, "@matomezu/base:page-create", { folder: asked.book, ...page })).toMatchObject(notAllowed)
  // ブックの外（書庫ホームの直下）には、ページのタイプだけで問うて作らない
  const outside = { type: QUESTION, title: "問い", fields: { question: "?" }, into: { newBinder: "相談" } }
  expect(act(USER, "@matomezu/base:page-create", { folder: HOME_ID, ...outside })).toMatchObject({ ok: false })
  expect(act(USER, "@matomezu/base:page-create", { folder: HOME_ID, type: "@matomezu/drawing:drawing" }).ok).toBe(true)
  // 作れるタイプなら作れる（断ったのはタイプ）
  const drawing = { type: "@matomezu/drawing:drawing", title: "図" }
  expect(act(ai, "@matomezu/base:worker-page-add", drawing).ok).toBe(true)
  expect(act(ai, "@matomezu/base:book-create", { title: "ブック", into: HOME_ID, page: drawing }).ok).toBe(true)
  const choices = { pick: "many", options: [{ label: "甲" }, { label: "乙" }] }
  expect(
    act(ai, "@matomezu/base:page-update", { fields: { question: "どれ？", choices } }, { page: asked.pages[0] }).ok,
  ).toBe(true)
  const found = findPage(book(asked.book), asked.pages[0])
  if (found === NO_PAGE) throw new Error("no page")
  expect(found.page).toMatchObject({
    question: "どれ？",
    choices: { pick: "many", options: [{ label: "甲" }, { label: "乙" }] },
  })
  expect(
    act(
      ai,
      "@matomezu/base:page-update",
      { fields: { choices: { pick: "one", options: [{ label: "同" }, { label: "同" }] } } },
      { page: asked.pages[0] },
    ).ok,
  ).toBe(false)
})

test("スニペットは文字どおりに持つ（行頭の空白も文字どおりの \\n も保つ）。空白だけの文と 6 つ以上は断り、page-update で替え、null で外す", () => {
  const { act, ai, book, withdraw } = world()
  const line = '  console.log("a\\nb")'
  const asked = act(ai, ASK, {
    title: "相談",
    questions: [{ ...NAME, snippets: [{ text: line, label: "Console に貼る 1 行" }, { text: "ls" }] }],
  }).result as { book: string; pages: [string]; sheet: string }
  withdraw(ai, asked)
  const page = () => {
    const found = findPage(book(asked.book), asked.pages[0])
    if (found === NO_PAGE) throw new Error("no page")
    return found.page
  }
  expect(snippetsOf(page())).toEqual([
    { id: expect.any(String), text: line, label: "Console に貼る 1 行" },
    { id: expect.any(String), text: "ls" },
  ])
  expect(act(ai, ASK, { title: "空", questions: [{ ...NAME, snippets: [{ text: " \n " }] }] }).ok).toBe(false)
  const many = Array.from({ length: MAX_SNIPPETS + 1 }, (_, i) => ({ text: `${i}` }))
  expect(act(ai, ASK, { title: "多い", questions: [{ ...NAME, snippets: many }] }).ok).toBe(false)
  const update = (snippets: unknown) =>
    act(ai, "@matomezu/base:page-update", { fields: { snippets } }, { page: asked.pages[0] })
  expect(update([{ text: "pwd" }]).ok).toBe(true)
  expect(snippetsOf(page())).toEqual([{ id: expect.any(String), text: "pwd" }])
  expect(update(null).ok).toBe(true)
  expect(snippetsOf(page())).toEqual([])
})

test("スニペットの文は書くときだけ字数を絞り、ページのデータでは長くても読める", () => {
  const { act, ai } = world()
  const long = "a".repeat(MAX_SNIPPET_LENGTH + 1)
  const refused = act(ai, ASK, { title: "長い", questions: [{ ...NAME, snippets: [{ text: long }] }] })
  expect(refused.ok).toBe(false)
  expect(JSON.stringify(refused)).toContain("where to paste it goes in the question or the label")
  expect(snippetsOf({ snippets: [{ text: long }] } as unknown as Parameters<typeof snippetsOf>[0])).toEqual([
    { text: long },
  ])
})

test("コールアウトは題と種類と文を持つ。2 つまで・同じ種類は 1 つ・題と文の字数（色なしは長め）を断り、page-update で替え、null で外す", () => {
  const { act, ai, book, withdraw } = world()
  const plain = { kind: "plain", title: "id の案", text: "- プラグイン\n- アクション" } as const
  const warn = { kind: "warn", title: "変えると困る所", text: "今の id は読み直さない" } as const
  const asked = act(ai, ASK, { title: "相談", questions: [{ ...NAME, callouts: [plain, warn] }] }).result as {
    book: string
    pages: [string]
    sheet: string
  }
  withdraw(ai, asked)
  const page = () => {
    const found = findPage(book(asked.book), asked.pages[0])
    if (found === NO_PAGE) throw new Error("no page")
    return found.page
  }
  expect(calloutsOf(page())).toEqual([
    { id: expect.any(String), ...plain },
    { id: expect.any(String), ...warn },
  ])
  const refused = (callouts: unknown) =>
    expect(act(ai, ASK, { title: "断り", questions: [{ ...NAME, callouts }] }).ok).toBe(false)
  refused([plain, warn, { kind: "info", title: "三", text: "三" }])
  refused([warn, { ...warn, title: "もう 1 つ" }])
  refused([{ ...plain, title: " " }])
  refused([{ ...plain, title: "a".repeat(MAX_CALLOUT_TITLE_LENGTH + 1) }])
  refused([{ ...plain, kind: "error" }])
  refused([{ ...warn, text: "a".repeat(MAX_CALLOUT_TEXT_LENGTH.warn + 1) }])
  const update = (callouts: unknown) =>
    act(ai, "@matomezu/base:page-update", { fields: { callouts } }, { page: asked.pages[0] })
  expect(update([warn]).ok).toBe(true)
  expect(calloutsOf(page())).toEqual([{ id: expect.any(String), ...warn }])
  expect(update(null).ok).toBe(true)
  expect(calloutsOf(page())).toEqual([])
  // （次に問うと取り下げた問いは消えるので、直す確かめのあとで問う）
  // 色なしは種類付きより長く書ける
  const longPlain = { ...plain, text: "a".repeat(MAX_CALLOUT_TEXT_LENGTH.plain) }
  expect(act(ai, ASK, { title: "長め", questions: [{ ...NAME, callouts: [longPlain] }] }).ok).toBe(true)
  refused([{ ...plain, text: "a".repeat(MAX_CALLOUT_TEXT_LENGTH.plain + 1) }])
})

test("答えている途中のクエスチョンが在るワーカーブックは、ワークルームを消しても消えず、きっかけの操作ごと断る。決着すれば消せる", () => {
  const { act, ai, room, book } = world()
  const asked = act(ai, ASK, { title: "相談", questions: [ONE] }).result as {
    book: string
    binder: string
    sheet: string
  }
  const id = asked.sheet
  const removed = act(USER, "@matomezu/base:workroom-remove", {}, { record: room })
  expect(removed).toMatchObject({ ok: false, reason: "denied", permission: "@matomezu/base:answering-binder" })
  expect(book(asked.book).id).toBe(asked.book)
  const settled = act(USER, "@matomezu/base:answer-sheet-settle", { sheet: id, book: asked.book, outcome: "cancelled" })
  expect(settled.ok).toBe(true)
  const again = act(USER, "@matomezu/base:workroom-remove", {}, { record: room })
  expect(again.ok).toBe(true)
})

test("決着したシートのクエスチョンが在るワーカーブックは、ワークルームを消すとフォローステップが消し、シートも同じ書き込みで消える", () => {
  const { act, ai, room, sheet } = world()
  const asked = act(ai, ASK, { title: "相談", questions: [ONE] }).result as {
    book: string
    binder: string
    sheet: string
  }
  const id = asked.sheet
  act(USER, "@matomezu/base:answer-sheet-settle", { sheet: id, book: asked.book, outcome: "cancelled" })
  expect(act(USER, "@matomezu/base:workroom-remove", {}, { record: room }).ok).toBe(true)
  expect(sheet(id)).toBeUndefined()
})

test("同じワークルームが次に問うと、キャンセルされた・取り下げたクエスチョンを同じ書き込みで消す。答えているシートのあるクエスチョン（取り下げて開き直した物）は残す", () => {
  const { act, ai, book, sheet } = world()
  const ask = (title: string) =>
    act(ai, ASK, { title, questions: [ONE] }).result as { book: string; binder: string; sheet: string }
  const open = (asked: { book: string; binder: string }) =>
    act(ai, "@matomezu/base:answer-sheet-open", { book: asked.book, binder: asked.binder }).result?.sheet as string
  const binders = (id: string) => book(id).lineup.flatMap(e => (e.kind === "binder" ? [e.id] : []))
  const cancelled = ask("キャンセルされる")
  const cancelledSheet = cancelled.sheet
  act(USER, "@matomezu/base:answer-sheet-settle", { sheet: cancelledSheet, book: cancelled.book, outcome: "cancelled" })
  const reopened = ask("開き直す")
  expect(binders(cancelled.book)).toEqual([reopened.binder])
  act(ai, "@matomezu/base:answer-sheet-withdraw", {}, { record: reopened.sheet })
  const answering = open(reopened)
  const next = ask("次の問い")
  expect(binders(cancelled.book)).toEqual([reopened.binder, next.binder])
  expect(sheet(cancelledSheet)).toBeUndefined()
  expect(sheet(answering)).toMatchObject({ state: "answering" })
})

test("サブミットで消えるのは、そのシートのクエスチョンだけ。同じブックのほかの答えているクエスチョンは残る", () => {
  const { act, ai, book, sheet } = world()
  const ask = (title: string) =>
    act(ai, ASK, { title, questions: [NAME] }).result as { book: string; binder: string; sheet: string }
  const first = ask("先の問い")
  const firstSheet = first.sheet
  const second = ask("あとの問い")
  const secondSheet = second.sheet
  const submitted = act(USER, "@matomezu/base:answer-sheet-settle", {
    sheet: firstSheet,
    book: first.book,
    outcome: "submitted",
  })
  expect(submitted.ok).toBe(true)
  expect(book(first.book).lineup.flatMap(e => (e.kind === "binder" ? [e.id] : []))).toEqual([second.binder])
  expect(sheet(secondSheet)).toMatchObject({ state: "answering" })
})

test("参加した AI に、参加の文（作業机の forAi）で、利用者に問うときはいつも question-ask で問うと伝える（問うとアンサーシートが開く）", () => {
  const forAi = myWorkdeskIn(CORE_CATALOG, sourceOf({}), {}, "r1").forAi
  expect(forAi).toContain(
    `ask with ${ASK} (it opens an answer sheet), not with your AI program's own tool for asking the user.`,
  )
})

test("図のスクラップは、スクラップボックスの項目のうちスクラップの物だけを確かめて取る（枠線の色を付けた枠でも取れ、形に合わない枠なら図は無い）", () => {
  const page = (props: object) =>
    ({ id: "p", type: QUESTION, items: [{ id: "s", item: SCRAP_BOX, x: 0, y: 0, props }] }) as unknown as ItemPage
  const scrap = { page: "x", area: { x: 0, y: 0, w: 200, h: 100 }, scale: 1 }
  expect(scrapOf(page({ ...scrap, line: "#ff0000" }))).toEqual(scrap)
  expect(scrapOf(page({ ...scrap, scale: -1 }))).toBeUndefined()
  expect(scrapOf({ id: "p", type: QUESTION } as unknown as ItemPage)).toBeUndefined()
})

test("問いの図は、AI の渡した範囲の下に余白を足して描く（範囲の下の端が字にかかっても切れない。余白は拡げた図の px で一定）", () => {
  const scrap = { page: "x", area: { x: 10, y: 600, w: 794, h: 240 }, scale: 1 }
  expect(figureScrapOf(scrap)).toEqual({ ...scrap, area: { x: 10, y: 600, w: 794, h: 240 + FIGURE_BOTTOM_MARGIN } })
  const twice = { ...scrap, scale: 2 }
  expect(figureScrapOf(twice).area.h * 2).toBe(240 * 2 + FIGURE_BOTTOM_MARGIN)
})

test("AI が書く問いの文・問いの名前・選択肢の説明は、字数（絵文字も 1 字）の上限までを受け、超えれば断る（問いの文は、目に見える物は図で・ほかの長い説明はワーカーブックのページにと。選択肢の説明は、問いの文で説明するようにと）。page-update も同じ", () => {
  const { act, ai, withdraw } = world()
  let n = 0
  const ask = (q: Record<string, unknown>) => act(ai, ASK, { title: `相談 ${n++}`, questions: [{ ...NAME, ...q }] })
  const said = (done: Done) => JSON.stringify(done)
  expect(ask({ question: "😀".repeat(MAX_QUESTION_LENGTH) }).ok).toBe(true)
  const long = ask({ question: "あ".repeat(MAX_QUESTION_LENGTH + 1) })
  expect(long.ok).toBe(false)
  expect(said(long)).toMatch(/show it with scrap.*worker-page-add/)
  expect(ask({ title: "題".repeat(MAX_QUESTION_TITLE_LENGTH) }).ok).toBe(true)
  expect(ask({ title: "題".repeat(MAX_QUESTION_TITLE_LENGTH + 1) }).ok).toBe(false)
  const described = (n: number) =>
    ask({ choices: { pick: "one", options: [{ label: "左", description: "説".repeat(n) }, { label: "右" }] } })
  expect(described(MAX_CHOICE_DESCRIPTION_LENGTH).ok).toBe(true)
  expect(said(described(MAX_CHOICE_DESCRIPTION_LENGTH + 1))).toContain("explain in the question")
  const asked = ask({}).result as { pages: [string]; sheet: string }
  withdraw(ai, asked)
  const update = (question: string) =>
    act(ai, "@matomezu/base:page-update", { fields: { question } }, { page: asked.pages[0] })
  expect(update("い".repeat(MAX_QUESTION_LENGTH)).ok).toBe(true)
  expect(said(update("い".repeat(MAX_QUESTION_LENGTH + 1)))).toMatch(/show it with scrap.*worker-page-add/)
})

test("問いの名前の上限は、AI が page-update・entry-rename で名前を変えるときにも効く", () => {
  const { act, ai, withdraw } = world()
  const long = "題".repeat(MAX_QUESTION_TITLE_LENGTH + 1)
  const asked = act(ai, ASK, { title: "名前の相談", questions: [NAME] }).result as { pages: [string]; sheet: string }
  withdraw(ai, asked)
  const rename = (who: Actor, title: string) =>
    act(who, "@matomezu/base:page-update", { title }, { page: asked.pages[0] })
  const refused = rename(ai, long)
  expect(refused.ok).toBe(false)
  expect(JSON.stringify(refused)).toContain("title:")
  expect(rename(ai, "題".repeat(MAX_QUESTION_TITLE_LENGTH)).ok).toBe(true)
  const renamed = act(ai, "@matomezu/base:entry-rename", { entry: asked.pages[0], title: long })
  expect(renamed.ok).toBe(false)
  expect(JSON.stringify(renamed)).toContain("title:")
})

test("上限より長い問いの文・選択肢の説明を持つクエスチョンのページも、ページの形に合う（読めない物にならない）", () => {
  expect(QUESTION_TYPE.fields.question.safeParse("あ".repeat(1000)).success).toBe(true)
  const choices = {
    pick: "one",
    options: [
      { id: "o1", label: "左", description: "説".repeat(500) },
      { id: "o2", label: "右" },
    ],
  }
  expect(CHOICES.safeParse(choices).success).toBe(true)
})

test("説明のページ（detail）は、同じワーカーブックのページを指す。無いページは断り、page-update で替え、null で外す", () => {
  const { bulk, act, ai, book, withdraw } = world()
  const done = bulk(ai, [
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/markdown:markdown", title: "前提" } },
    {
      action: ASK,
      args: { title: "相談", questions: [{ ...NAME, detail: "x" }] },
      fill: [{ into: "args.questions.0.detail", result: 0, path: "page" }],
    },
  ])
  expect(done.ok).toBe(true)
  const [made, asked] = (
    done as unknown as { results: [{ page: string }, { book: string; pages: [string]; sheet: string }] }
  ).results
  withdraw(ai, asked)
  const page = () => {
    const found = findPage(book(asked.book), asked.pages[0])
    if (found === NO_PAGE) throw new Error("no page")
    return found.page
  }
  expect(detailOf(page())).toBe(made.page)
  expect(act(ai, ASK, { title: "無い", questions: [{ ...NAME, detail: "nowhere" }] })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("is not a page of that worker book"),
  })
  const update = (detail: unknown) =>
    act(ai, "@matomezu/base:page-update", { fields: { detail } }, { page: asked.pages[0] })
  expect(update(made.page).ok).toBe(true)
  const other = act(ai, "@matomezu/base:worker-page-add", { type: "@matomezu/markdown:markdown", title: "別の前提" })
  const otherPage = (other.result as { page: string }).page
  expect(update(otherPage).ok).toBe(true)
  expect(detailOf(page())).toBe(otherPage)
  expect(update(null).ok).toBe(true)
  expect(detailOf(page())).toBeUndefined()
})

test("owner を省けば今の作業のブックに、workroom ならワークルーム自身のブックに問う。説明のページはそのブックのページを指す", () => {
  const { act, ai, room, records } = world()
  act(USER, "@matomezu/taskboard:project-add", { name: "P" })
  const project = Object.values(records()["@matomezu/taskboard:project"] ?? {})[0] as {
    id: string
    workingLane?: string
  }
  const doing = project.workingLane
  act(USER, "@matomezu/taskboard:ticket-add", { project: project.id, name: "t", lane: doing, assignees: [room] })
  const work = act(ai, ASK, { title: "作業の相談", questions: [NAME] })
  const own = act(ai, ASK, { title: "管理の相談", questions: [NAME], owner: "workroom" })
  expect(work.ok && own.ok).toBe(true)
  const workBook = work.result?.book as string
  const ownBook = own.result?.book as string
  expect(workBook).not.toBe(ownBook)
  // owner work は今の作業のブック
  expect(act(ai, ASK, { title: "続き", questions: [NAME], owner: "work" }).result?.book).toBe(workBook)
  // 説明のページは、選んだブックのページでなければ断る
  const page = act(ai, "@matomezu/base:worker-page-add", {
    type: "@matomezu/markdown:markdown",
    title: "説明",
    owner: "workroom",
  })
  expect(page.result?.book).toBe(ownBook)
  const detail = page.result?.page as string
  expect(act(ai, ASK, { title: "説明つき", questions: [{ ...NAME, detail }], owner: "workroom" }).ok).toBe(true)
  expect(act(ai, ASK, { title: "説明つき", questions: [{ ...NAME, detail }] })).toMatchObject({ ok: false })
})

test("相談されている間、問うた AI は相談を読んで「読んだ」にしたあとも、クエスチョンのフィールドを直し、相談に答えるのを 1 回のバルクで行える。ラベルを変えなかった選択肢は id を継ぎ、付けた伝言も残る", () => {
  const { act, bulk, ai, room, book, sheet, annotations } = world()
  const asked = act(ai, ASK, { title: "相談", questions: [ONE, NAME] }).result as {
    book: string
    binder: string
    pages: [string, string]
    sheet: string
  }
  const id = asked.sheet
  // 伝言は、AI が入っているワークルームにだけ送れる
  const who = act(USER, "@matomezu/base:participant-request", {
    ai: "claude",
    model: "opus",
    env: "wsl",
    sessionName: "桜",
    link: "link-桜",
  }).result?.participant as string
  expect(act(USER, "@matomezu/base:participant-accept", { workroom: room }, { record: who }).ok).toBe(true)
  const first = findPage(book(asked.book), asked.pages[0])
  if (first === NO_PAGE) throw new Error("no page")
  const choice = (first.page as unknown as { choices: { options: { id: string }[] } }).choices.options[0]?.id as string
  const noted = act(
    USER,
    "@matomezu/base:note-add",
    { workroom: room, anchors: [choice], text: "箇条書きに", removeOnRead: false },
    { page: asked.pages[0] },
  )
  expect(noted).toMatchObject({ ok: true })
  const note = (noted as { result: { note: string } }).result.note
  expect(sheet(id).consults).toEqual([{ page: asked.pages[0], note, text: "箇条書きに", state: "asking" }])
  // 問うた AI が読むと「読んだ」になり、まだ答えられないが、AI は直せる
  expect(act(ai, "@matomezu/base:note-read", { note }, { page: asked.pages[0] })).toMatchObject({ ok: true })
  expect(sheet(id).consults?.map(c => c.state)).toEqual(["seen"])
  const fix = {
    question: "次のどちら？\n- 左\n- 奥",
    choices: { pick: "one", options: [{ label: "左" }, { label: "奥" }] },
  }
  const done = bulk(ai, [
    { action: "@matomezu/base:page-update", args: { fields: fix }, on: { page: asked.pages[0] } },
    {
      action: "@matomezu/base:answer-sheet-consult-answer",
      args: { answers: [{ note, text: "箇条書きにしました" }] },
      on: { record: id },
    },
  ])
  expect(done.ok).toBe(true)
  expect(sheet(id).consults?.map(c => c.state)).toEqual(["answered"])
  const fixed = findPage(book(asked.book), asked.pages[0])
  if (fixed === NO_PAGE) throw new Error("no page")
  const options = (fixed.page as unknown as { choices: { options: { id: string; label: string }[] } }).choices.options
  expect(options[0]).toMatchObject({ id: choice, label: "左" })
  expect(options[1]?.id).not.toBe(choice)
  expect(annotations()[asked.pages[0]]).toEqual([expect.objectContaining({ anchors: [choice] })])
})

test("問いにツアーを付けられる。機能台帳に無いランドマークと、ページを言わずに物を指すスポットは断る。page-update で替え、null で外す", () => {
  const { act, ai, book, withdraw } = world()
  const spots = [
    { text: "ここを直します", book: "b1", page: "p1", ids: ["i1"] },
    { text: "郵便はここから", landmark: "@matomezu/control-center:mailbox-button" },
    { text: "おしまい" },
  ]
  const asked = act(ai, ASK, { title: "相談", questions: [{ ...NAME, tour: spots }] }).result as {
    book: string
    pages: [string]
    sheet: string
  }
  withdraw(ai, asked)
  const page = () => {
    const found = findPage(book(asked.book), asked.pages[0])
    if (found === NO_PAGE) throw new Error("no page")
    return found.page
  }
  expect(tourOf(page())).toEqual(spots)
  const refused = act(ai, ASK, {
    title: "無い",
    questions: [{ ...NAME, tour: [{ text: "無い部品", landmark: "@matomezu/base:nothing" }] }],
  })
  expect(refused).toMatchObject({ ok: false, reason: "bad-args" })
  expect(
    act(ai, ASK, { title: "頁なし", questions: [{ ...NAME, tour: [{ text: "物", book: "b1", ids: ["i1"] }] }] }).ok,
  ).toBe(false)
  const update = (tour: unknown) =>
    act(ai, "@matomezu/base:page-update", { fields: { tour } }, { page: asked.pages[0] })
  expect(update([{ text: "替えた" }]).ok).toBe(true)
  expect(tourOf(page())).toEqual([{ text: "替えた" }])
  expect(update([{ text: "無い部品", landmark: "@matomezu/base:nothing" }])).toMatchObject({
    ok: false,
    reason: "bad-args",
  })
  expect(update(null).ok).toBe(true)
  expect(tourOf(page())).toEqual([])
})

test("スニペットとコールアウトにも id を振り、直すときは同じ文（コールアウトは種類と文）の物が id を継ぐ。名前は、選択肢はラベル・スニペットは見出し（無ければ文）・コールアウトは題", () => {
  const { act, ai, book, withdraw } = world()
  const asked = act(ai, ASK, {
    title: "相談",
    questions: [
      {
        ...ONE,
        snippets: [{ text: "npm i", label: "入れる" }, { text: "npm t" }],
        callouts: [{ kind: "warn", title: "注意", text: "消えます" }],
      },
    ],
  }).result as { book: string; pages: [string]; sheet: string }
  withdraw(ai, asked)
  type Parts = {
    choices: { options: { id: string }[] }
    snippets: { id: string }[]
    callouts: { id: string }[]
    sheet: string
  }
  const parts = () => {
    const found = findPage(book(asked.book), asked.pages[0])
    if (found === NO_PAGE) throw new Error("no page")
    return { page: found.page, ...(found.page as unknown as Parts) }
  }
  const before = parts()
  const labelOf = CORE_CATALOG.pageTypes.get(QUESTION)?.labelOf
  expect(
    [before.choices.options[0]?.id, ...before.snippets.map(x => x.id), before.callouts[0]?.id].map(id =>
      labelOf?.(before.page, id as string),
    ),
  ).toEqual(["左", "入れる", "npm t", "注意"])
  const update = act(
    ai,
    "@matomezu/base:page-update",
    {
      fields: {
        snippets: [{ text: "npm i", label: "入れ方" }, { text: "npm test" }],
        callouts: [{ kind: "warn", title: "気を付けて", text: "消えます" }],
      },
    },
    { page: asked.pages[0] },
  )
  expect(update.ok).toBe(true)
  const after = parts()
  expect(after.snippets[0]?.id).toBe(before.snippets[0]?.id)
  expect(after.snippets[1]?.id).not.toBe(before.snippets[1]?.id)
  expect(after.callouts[0]?.id).toBe(before.callouts[0]?.id)
})

test("AI に見せるスニペットの説明は、問うときも直すときも、貼る先を枠の文に入れず質問文か見出しに書くと言う（M-0741）", () => {
  const ai = aiCatalog(assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER))
  const ask = ai.actions.find(a => a.id === ASK)
  const question = ai.pageTypes.find(t => t.id === QUESTION_TYPE.id)
  for (const shown of [ask?.args, question?.fields.add, question?.fields.update])
    expect(JSON.stringify(shown)).toContain(
      "where to paste it and what to do before or after go in the question or the label, not in the text",
    )
})

test("納品の確認の抜粋・確かめた事・結果は、利用者がそのまま読む文だと AI に見せる形に書く", () => {
  const ai = aiCatalog(assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER))
  const args = ai.actions.find(a => a.id === ASK)?.args as {
    properties: { review: { oneOf: { properties: Record<string, { description?: string }> }[] } }
  }
  const [, document, process] = args.properties.review.oneOf
  for (const shown of [document?.properties.excerpt, process?.properties.checked, process?.properties.result]) {
    expect(shown).not.toHaveProperty("$ref")
    expect(shown?.description).toContain("in words the user reads as they are, not an id")
  }
})
