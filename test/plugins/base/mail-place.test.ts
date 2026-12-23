// 郵便の行き先の今の場所（base/mail/place.ts の mailPlace）: ブック・ページ・物のどれが無くなっても無い（GONE）。物は 1 つでも残っていれば有る。
// ページを指す郵便は、ページの id で今のブックを探す。レコードを指す郵便は、レコードの表で探す

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
import { HOME_ID, type Library, pageMetaRowOf } from "../../../web/src/core/folders"
import type { Records } from "../../../web/src/core/records"
import { addPageIn, createBookIn } from "../../../web/src/plugins/base"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MailSchema, type StagePlace } from "../../../web/src/plugins/base/mail/mail"
import { GONE, mailPlace, openToOf } from "../../../web/src/plugins/base/mail/place"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { libraryWith, newStore } from "../../support"

// レコードの表を足した書庫 l（records が無ければ、レコードを持たない）
const withRecords = (l: Library, records: Records = {}) => ({ ...l, records })

// 郵便 m の行き先が今あるか（無い郵便は null）
const placeExists = (m: Mail, from: Library) => {
  const place = mailPlace(m, withRecords(from))
  return place === null ? null : place !== GONE
}

function ready() {
  const store = newStore()
  expect(createBookIn(store, "s1", { into: HOME_ID, title: "図" })).toBe(true)
  const books = store.state.getState()
  const id = Object.keys(books.books).at(-1)!
  return { books, id }
}
const mail = (to: Mail["to"]): Mail =>
  ({ id: "m1", mail: "@matomezu/base:letter", from: "x", sentAt: "t", props: {}, to }) as Mail

test("行き先の無い郵便は null。ブックが無ければ false、ブックだけを指していればあれば true", () => {
  const { books, id } = ready()
  expect(placeExists(mail(undefined), books)).toBeNull()
  expect(placeExists(mail({ book: "nope" }), books)).toBe(false)
  expect(placeExists(mail({ book: id }), books)).toBe(true)
})

test("ページを指しているときは、そのページがブックに無ければ false", () => {
  const { books, id } = ready()
  expect(placeExists(mail({ book: id, page: "nope" }), books)).toBe(false)
})

test("物を指しているときは、1 つでも今もあれば true、どれも無ければ false", () => {
  const store = newStore()
  expect(createBookIn(store, "s1", { into: HOME_ID, title: "図" })).toBe(true)
  expect(addPageIn(store, "s1", { type: "@matomezu/drawing:drawing", title: "p" })).toBe(true)
  const id = Object.keys(store.state.getState().books).at(-1)!
  const page = pagesOf(store.state.getState().books[id]!)[0]?.id ?? ""
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
    { page },
  )
  expect(placed.ok).toBe(true)
  const item = (placed as { result: { item: string } }).result.item
  const books = store.state.getState()
  expect(placeExists(mail({ book: id, page, ids: [item] }), books)).toBe(true)
  expect(placeExists(mail({ book: id, page, ids: ["gone", item] }), books)).toBe(true)
  expect(placeExists(mail({ book: id, page, ids: ["gone"] }), books)).toBe(false)
})

test("ページを指す郵便は、ページが別のブックへ移っていれば、移った先のブックを行き先にする（言うブックに在れば、そのブック）", () => {
  const b1 = testBook("b1", "前", [drawingPage("p2", { title: "2" })])
  const b2 = testBook("b2", "後", [drawingPage("p1", { title: "1" })])
  const books = withRecords(libraryWith([b1, b2]))
  expect(mailPlace(mail({ book: "b1", page: "p1" }), books)).toEqual({ book: "b2", page: "p1" })
  expect(mailPlace(mail({ book: "b1", page: "p2" }), books)).toEqual({ book: "b1", page: "p2" })
  expect(mailPlace(mail({ book: "gone", page: "p1" }), books)).toEqual({ book: "b2", page: "p1" })
  expect(mailPlace(mail({ book: "b1", page: "nope" }), books)).toBe(GONE)
})

test("ブックとページは中身を持っていなくても表で探し、物は中身を持っていないページでは確かめない（在るとする）", () => {
  const b1 = testBook("b1", "前", [drawingPage("p1", { title: "1" })])
  const library = withRecords(libraryWith([b1]))
  const unheld = { ...library, pages: { p1: pageMetaRowOf(library.pages.p1!) } }
  expect(mailPlace(mail({ book: "b1" }), unheld)).toEqual({ book: "b1" })
  expect(mailPlace(mail({ book: "x", page: "p1" }), unheld)).toEqual({ book: "b1", page: "p1" })
  expect(mailPlace(mail({ book: "b1", page: "p1", ids: ["gone"] }), unheld)).toEqual({
    book: "b1",
    page: "p1",
    ids: ["gone"],
  })
  expect(mailPlace(mail({ book: "b1", page: "p1", ids: ["gone"] }), library)).toBe(GONE)
})

test("レコードを指す郵便は、その種類のそのレコードがレコードの表に在れば、郵便の言うまま。無ければ GONE", () => {
  const library = withRecords(libraryWith([]), { "@x/a:ticket": { t1: { id: "t1" } } })
  expect(mailPlace(mail({ kind: "@x/a:ticket", id: "t1" }), library)).toEqual({ kind: "@x/a:ticket", id: "t1" })
  expect(mailPlace(mail({ kind: "@x/a:ticket", id: "t2" }), library)).toBe(GONE)
  expect(mailPlace(mail({ kind: "@x/a:other", id: "t1" }), library)).toBe(GONE)
})

test("ブックの外のページとバインダも行き先になる。ページを指す郵便は、ページが今在る所（ブック・外のバインダ・外の 1 枚）を行き先にする", () => {
  const binder = testBinder("n1", "束", SLIDE, testPage(SLIDE, "s1", { title: "1" }))
  const l = withRecords(
    libraryWith(
      [testBook("b1", "本", [drawingPage("p1", { title: "1" })])],
      [drawingPage("o1", { title: "外" }), binder],
    ),
  )
  const at = (to: Mail["to"]) => mailPlace(mail(to), l)
  expect(at({ page: "o1" })).toEqual({ page: "o1" })
  expect(at({ book: "b1", page: "o1" })).toEqual({ page: "o1" })
  expect(at({ page: "p1" })).toEqual({ book: "b1", page: "p1" })
  expect(at({ page: "s1" })).toEqual({ book: "n1", page: "s1" })
  expect(at({ book: "n1" })).toEqual({ book: "n1" })
  expect(at({ page: "o1", ids: ["gone"] })).toBe(GONE)
  expect(at({ book: "n1", ids: ["gone"] })).toBe(GONE)
  expect(at({ page: "nope" })).toBe(GONE)
  expect(at({ book: "o1" })).toBe(GONE)
  // 開く物: 外のページ・外のバインダ・ブック
  const opens = (to: Mail["to"]) => openToOf(at(to) as StagePlace, l)
  expect(opens({ page: "o1" })).toEqual({ to: "page", page: "o1" })
  expect(opens({ page: "s1" })).toEqual({ to: "binder", binder: "n1" })
  expect(opens({ page: "p1" })).toEqual({ to: "book", book: "b1" })
})

test("残した郵便の行き先は、書いた形のまま読める", () => {
  const read = (to: unknown) => MailSchema.shape.to.parse(to)
  for (const to of [
    { book: "b1", page: "p1", ids: ["x"] },
    { page: "p1", ids: ["x"] },
    { page: "p1" },
    { kind: "@x/a:ticket", id: "t1" },
  ])
    expect(read(to)).toEqual(to as never)
})
