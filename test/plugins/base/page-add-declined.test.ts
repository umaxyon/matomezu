// ページを足すとき（page-add と、それを使う page-create・book-create）に断ったら、どれが誤っているかを添えた断り（Declined）を AI に返す。
// page-update のフィールドの誤りも、同じ文で断る

import { expect, test } from "bun:test"
import { z } from "zod"
import { AI } from "../../../web/src/core/actor"
import { type CoreCatalog, pageType } from "../../../web/src/core/core-catalog"
import { HOME_ID, TRASH_ID } from "../../../web/src/core/folders"
import { performIn } from "../../../web/src/core/perform-world"
import type { Page, StageLineup } from "../../../web/src/core/schema/book"
import { type NewPageArgs, pageAddedTo, withNewPage } from "../../../web/src/plugins/base/pages/page-add"
import { pageFieldsWay, writeFields } from "../../../web/src/plugins/base/pages/page-fields"
import { delegatedDeclined } from "../../../web/src/plugins/base/utils/refusal"
import { actionCtx, CORE_CATALOG, newStore, unmarked } from "../../support"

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
  return "declined" in done ? unmarked(done.declined) : "added"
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
  // 形に合わない設定の項目とフィールドの断りは、そのタイプの形を読む先を言う（ページのタイプの全文を読まずに送った AI も、次は読んでから送れる）
  expect(declinedOf({ type: DRAWING, settings: { c: 1 } })).toEndWith(
    ` (settings of the page type: read with actions ids [${DRAWING}])`,
  )
  expect(declinedOf({ type: MARKDOWN, fields: { html: "a" } })).toBe(
    `fields does not take html (fields.add of the page type: read with actions ids [${MARKDOWN}])`,
  )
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
  // 断りは、そのタイプの項目の形を読む先を言う
  const text = expect.stringContaining(
    `settings.c is not a setting of ${DRAWING} pages (settings of the page type: read with actions ids [${DRAWING}])`,
  )
  expect(perform("@matomezu/base:page-add", wrong, { book: "b1" })).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:page-create", { ...wrong, folder: "b1" })).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:page-create", { ...wrong, folder: HOME_ID })).toMatchObject({ detail: text })
  expect(perform("@matomezu/base:book-create", { title: "x", page: wrong })).toMatchObject({ detail: text })
})

test("AI が知らないタイプに名前を付けて足しても、名前が無いときと同じ文で断る", () => {
  const s = newStore().state.getState()
  const { pages, folders, settings, annotations, records, counters } = s
  const as = (action: string, args: object, on?: { book: string }) =>
    performIn({ pages, folders, settings, annotations, records, counters }, action, args, on, actionCtx({ actor: AI }))
  const detail = "type: there is no page type nothing (pageTypes in actions)"
  for (const page of [{ type: "nothing" }, { type: "nothing", title: "題" }]) {
    expect(as("@matomezu/base:page-add", page, { book: "b1" })).toMatchObject({ ok: false, detail })
    expect(as("@matomezu/base:page-create", { ...page, folder: "b1" })).toMatchObject({ ok: false, detail })
    expect(as("@matomezu/base:book-create", { title: "x", page })).toMatchObject({ ok: false, detail })
  }
})

test("アクションデリゲートの断りは、run が添えた理由か、断りのわけの文になる（理由を言わない run は、core が文を入れる）", () => {
  expect(delegatedDeclined({ ok: false, reason: "refused", declined: { declined: "why" } }, "x")).toEqual({
    declined: "why",
  })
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
  expect(update({ settings: { c: 1 } })).toMatchObject({
    detail: expect.stringContaining(`settings.c is not a setting of ${MARKDOWN} pages (`),
  })
})

test("page-update は、文字のフィールドの置き換えの誤りを、どの引数かを言って断る", () => {
  const store = newStore()
  const done = store.actions.perform(
    "@matomezu/base:page-add",
    { type: MARKDOWN, fields: { text: "a b a" } },
    { book: "b1" },
  )
  if (!done.ok) throw new Error(JSON.stringify(done))
  const page = (done.result as { page: string }).page
  const update = (fields: Record<string, unknown>) =>
    store.actions.perform("@matomezu/base:page-update", { fields }, { page })
  expect(update({ text: "x", find: "a", replace: "c" })).toMatchObject({
    detail: "fields.text: not with find or replace",
  })
  expect(update({ replace: "c" })).toMatchObject({ detail: "fields.find: not given with replace" })
  expect(update({ find: "a" })).toMatchObject({ detail: "fields.replace: not given with find" })
  expect(update({ find: "z", replace: "c" })).toMatchObject({ detail: "fields.find: it does not occur in text" })
  expect(update({ find: "a", replace: "c" })).toMatchObject({
    detail: "fields.find: it occurs twice or more in text (overlaps counted)",
  })
  expect(update({ find: "b", replace: "c" }).ok).toBe(true)
})

test("タイプの受け方が断れば、その文をそのまま返す。タイプのフィールドでない物を書けば、アクションの誤りとして断る", () => {
  const X = "@ex/x:x"
  const def = (write: () => { fields: Record<string, unknown> } | { declined: string }) => ({
    ...pageType(CORE_CATALOG, MARKDOWN),
    id: X,
    pageFieldsInput: { update: pageFieldsWay({ args: z.strictObject({}), write }) },
  })
  const catalogWith = (write: () => { fields: Record<string, unknown> } | { declined: string }) =>
    ({ ...CORE_CATALOG, pageTypes: new Map([...CORE_CATALOG.pageTypes, [X, def(write)]]) }) as unknown as CoreCatalog
  const page = { kind: "page", id: "p", type: X, title: "t", text: "" } as unknown as Page
  const write = (catalog: CoreCatalog) => writeFields(catalog, page, {}, "update", () => "n")
  expect(write(catalogWith(() => ({ declined: "fields: no" })))).toEqual({ declined: "fields: no" })
  expect(write(catalogWith(() => ({ fields: { other: 1, text: "a" } })))).toEqual({
    declined: `the ${X} page type wrote fields it does not hold (other); this is a fault of the action, not of the request: tell the user`,
  })
})

test("page-create は、ページを作れないバインダ・ブックを、どれに当たったかを言って断る", () => {
  const store = newStore()
  const { perform } = store.actions
  const made = perform("@matomezu/base:page-add", { type: SLIDE, into: { newBinder: "束" } }, { book: "b1" })
  if (!made.ok) throw new Error(JSON.stringify(made))
  const binder = (made.result as { binder: string }).binder
  expect(
    unmarked((perform("@matomezu/base:page-create", { type: SLIDE, folder: binder }) as { detail: string }).detail),
  ).toBe(`folder: binder ${binder} is in book b1: give the book as folder and the binder as into.binder`)
  expect(perform("@matomezu/base:entry-trash", { entry: "b1" }).ok).toBe(true)
  expect(
    unmarked((perform("@matomezu/base:page-create", { type: DRAWING, folder: "b1" }) as { detail: string }).detail),
  ).toBe("folder: book b1 is in the trash")
  const inTrash = perform("@matomezu/base:page-create", { type: DRAWING, folder: TRASH_ID }) as { detail: string }
  expect(unmarked(inTrash.detail)).toBe(`folder: ${TRASH_ID} is the trash or in it`)
})
