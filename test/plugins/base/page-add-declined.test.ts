// ページを足すとき（page-add と、それを使う page-create・book-create）に断ったら、どれが誤っているかを添えた断り（Declined）を AI に返す。
// page-update のフィールドの誤りも、同じ文で断る

import { expect, test } from "bun:test"
import { HOME_ID } from "../../../web/src/core/folders"
import type { StageLineup } from "../../../web/src/core/schema/book"
import { type NewPageArgs, pageAddedTo, withNewPage } from "../../../web/src/plugins/base/pages/page-add"
import { delegatedDeclined } from "../../../web/src/plugins/base/utils/refusal"
import { CORE_CATALOG, newStore } from "../../support"

const DRAWING = "@matomezu/drawing:drawing"
const SLIDE = "@matomezu/slide-page:slide"
const MARKDOWN = "@matomezu/markdown:markdown"
const QUESTION = "@matomezu/question:question"
const ROUTE = "@matomezu/line:line-route"

const ctx = () => {
  let n = 0
  return { lang: "en", newId: () => `id${++n}` }
}
const empty: StageLineup = { id: "b", lineup: [] }
const declinedOf = (args: NewPageArgs, book: StageLineup = empty): string => {
  const done = withNewPage(CORE_CATALOG, book, args, ctx())
  return "declined" in done ? done.declined : "added"
}

test("withNewPage は、断るわけを 1 文で返す", () => {
  const cases: [NewPageArgs, string][] = [
    [{ type: "@ex/none:none" }, "type: there is no page type @ex/none:none (pageTypes in actions)"],
    [{ type: SLIDE }, `into: ${SLIDE} pages go in a binder, so into is needed`],
    [{ type: DRAWING, into: { newBinder: "x" } }, `into: ${DRAWING} pages do not go in a binder, so into is not taken`],
    [{ type: SLIDE, into: { binder: "nope" } }, "into.binder: there is no binder nope here"],
    [{ type: DRAWING, index: 1 }, "index: past the end (at most 0)"],
    [{ type: DRAWING, paper: "@ex/none:paper" }, "paper: @ex/none:paper"],
    [{ type: MARKDOWN, grows: "right" }, `grows: right cannot be chosen for ${MARKDOWN} pages`],
    [{ type: DRAWING, settings: { c: 1 } }, `settings.c is not a setting of ${DRAWING} pages`],
    [{ type: DRAWING, settings: { [ROUTE]: "zigzag" } }, `settings.${ROUTE}: `],
    [{ type: DRAWING, fields: { text: "a" } }, `fields: ${DRAWING} pages have no fields`],
    [{ type: MARKDOWN, fields: { text: 1 } }, "fields.text: "],
    [{ type: MARKDOWN, fields: { html: "a" } }, "fields does not take html"],
  ]
  for (const [args, text] of cases) expect(declinedOf(args)).toStartWith(text)
})

test("withNewPage は、バインダが違うタイプのページを持てば、どのタイプかを言って断る", () => {
  const book: StageLineup = {
    id: "b",
    lineup: [{ kind: "binder", id: "q", title: "Q", pageType: QUESTION, pages: [] }],
  } as unknown as StageLineup
  expect(declinedOf({ type: SLIDE, into: { binder: "q" } }, book)).toBe(
    `into.binder: binder q holds ${QUESTION} pages, not ${SLIDE} pages`,
  )
})

test("page-add・page-create・book-create は、断るわけを detail で返す", () => {
  const store = newStore()
  const { perform } = store.actions
  const wrong = { type: DRAWING, settings: { c: 1 } }
  const text = `settings.c is not a setting of ${DRAWING} pages`
  expect(perform("@matomezu/base:page-add", wrong, { book: "b1" })).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:page-create", { ...wrong, folder: "b1" })).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:page-create", { ...wrong, folder: HOME_ID })).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:page-create", wrong)).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:book-create", { title: "x", page: wrong })).toMatchObject({ detail: text })
})

test("アクションデリゲートの断りは、run が添えた理由か、断りのわけの文になる", () => {
  expect(delegatedDeclined({ ok: false, reason: "refused", declined: { declined: "why" } }, "x")).toEqual({
    declined: "why",
  })
  expect(delegatedDeclined({ ok: false, reason: "refused" }, "x").declined).toBe("x could not be done here")
  expect(delegatedDeclined({ ok: false, reason: "not-allowed" }, "x").declined).toStartWith("x is not allowed here")
})

test("page-update は、フィールドの誤りを detail で返す", () => {
  const store = newStore()
  const done = store.actions.perform("@matomezu/base:page-add", { type: MARKDOWN }, { book: "b1" })
  if (!done.ok) throw new Error(JSON.stringify(done))
  const page = (done.result as { page: string }).page
  expect(store.actions.perform("@matomezu/base:page-update", { fields: { text: 1 } }, { page })).toMatchObject({
    detail: expect.stringMatching(/^fields\.text: /),
  })
})

test("プラグイン API の pageAddedTo は、足せないわけを declined だけの形で返す", () => {
  expect(pageAddedTo(CORE_CATALOG, empty, { type: "@ex/none:none" }, ctx())).toEqual({
    declined: "type: there is no page type @ex/none:none (pageTypes in actions)",
  })
})

test("page-update は、紙・増やす向き・設定の誤りを detail で返す", () => {
  const store = newStore()
  const done = store.actions.perform("@matomezu/base:page-add", { type: MARKDOWN }, { book: "b1" })
  if (!done.ok) throw new Error(JSON.stringify(done))
  const page = (done.result as { page: string }).page
  const update = (args: Record<string, unknown>) => store.actions.perform("@matomezu/base:page-update", args, { page })
  expect(update({ paper: "@ex/none:paper" })).toMatchObject({
    detail: expect.stringMatching(/^paper: @ex\/none:paper /),
  })
  expect(update({ grows: "right" })).toMatchObject({
    detail: `grows: right cannot be chosen for ${MARKDOWN} pages (grows of the page type in actions)`,
  })
  expect(update({ settings: { c: 1 } })).toMatchObject({ detail: `settings.c is not a setting of ${MARKDOWN} pages` })
})
