// 郵便の行き先の今の場所（開くときに探す。無ければ「行き先がありません」と出す）。ブックとページは、ページとフォルダの表で探す（中身を持っていなくても）。
// レコードは、画面の持つレコードの表で探す

import { anchorIds } from "../../../core/annotation"
import { pagesOf } from "../../../core/book"
import { isHeld, type Library, pageIn } from "../../../core/folders"
import { openableBookMetaIn } from "../../../core/folders-tree"
import type { Records } from "../../../core/records"
import { openablePageRow } from "../utils/page-row"
import { type BookPlace, isRecordPlace, type Mail, type MailTo } from "./mail"

// 郵便の行き先の今の場所: ブック book（ページを指す郵便なら、そのページが今在るブック）と、ページ page と物 ids（郵便のまま）か、レコード（郵便のまま）
export type MailPlace = MailTo
// 行き先が今は無い
export const GONE = "gone"

// 郵便 m の行き先の、書庫とレコードの表 from（ゴミ箱のブックは除く）の中の今の場所（行き先の無い郵便は null、今は無ければ GONE）。
// ページを指す郵便は、ページの id で探す（郵便を送ったあとにページが別のブックへ移っても、移った先を開く）。
// 物は、中身を持っているページでだけ確かめる（持っていないページが在れば、在るとする）
export function mailPlace(m: Mail, from: Library & { records: Records }): MailPlace | typeof GONE | null {
  const to = m.to
  if (!to) return null
  if (isRecordPlace(to)) return from.records[to.kind]?.[to.id] !== undefined ? to : GONE
  return bookPlace(to, from)
}

function bookPlace(to: BookPlace, from: Library): BookPlace | typeof GONE {
  const at = to.page ? openablePageRow(from, to.page)?.outermost : undefined
  const meta = to.page ? undefined : openableBookMetaIn(from, to.book)
  const book = to.page ? (at?.kind === "book" ? at.id : undefined) : meta?.id
  if (book === undefined) return GONE
  const place = { ...to, book }
  if (!to.ids) return place
  // 物は、行き先のページの中で探す（ページを言わない郵便は、ブックのどのページでも）
  const pages = meta ? pagesOf(meta).map(p => p.id) : to.page ? [to.page] : []
  if (
    pages.some(id => {
      const row = from.pages[id]
      return row !== undefined && !isHeld(row)
    })
  )
    return place
  const found = pages.some(id => {
    const page = pageIn(from.pages, id)
    const ids = page ? anchorIds(page) : new Set<string>()
    return to.ids?.some(i => ids.has(i))
  })
  return found ? place : GONE
}

// 郵便 m の行き先を開くときの場所: 今の場所（mailPlace）。今は無ければ、郵便が言う場所のまま。行き先の無い郵便なら undefined
export function placeNow(m: Mail, from: Library & { records: Records }): MailPlace | undefined {
  const place = mailPlace(m, from)
  return place === GONE ? m.to : (place ?? undefined)
}
