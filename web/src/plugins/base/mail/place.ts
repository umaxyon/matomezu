// 郵便の行き先の今の場所（開くときに探す。無ければ「行き先がありません」と出す）。ブックとページは、ページとフォルダの表で探す（中身を持っていなくても）。
// レコードは、画面の持つレコードの表で探す

import { anchorIds } from "../../../core/annotation"
import { pagesOf } from "../../../core/book"
import { isHeld, type Library, pageIn } from "../../../core/folders"
import { openableBookMetaIn, outsideBinderMetaIn } from "../../../core/folders-tree"
import type { Records } from "../../../core/records"
import type { OpenTo } from "../../../store/actions"
import { openablePageRow } from "../utils/page-row"
import { isRecordPlace, type Mail, type MailTo, type StagePlace } from "./mail"

// 郵便の行き先の今の場所: ブックかブックの外のバインダ book（ページを指す郵便なら、そのページが今在る所。ブックの外のページ 1 枚なら無い）と、ページ page と物 ids（郵便のまま）か、レコード（郵便のまま）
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
  return stagePlace(to, from)
}

function stagePlace(to: StagePlace, from: Library): StagePlace | typeof GONE {
  const place = to.page ? placeOfPage(to, to.page, from) : to
  // 物は、行き先のページの中で探す（ページを言わない郵便は、中のどのページでも）
  const pages = to.page ? [to.page] : "book" in to ? pageIdsIn(from, to.book) : undefined
  if (place === GONE || pages === undefined) return GONE
  if (!to.ids) return place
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

// 開けるブックか、ブックの外のバインダ id の、中のページの id（開けなければ undefined）
function pageIdsIn(from: Library, id: string): readonly string[] | undefined {
  const book = openableBookMetaIn(from, id)
  return (book ? pagesOf(book) : outsideBinderMetaIn(from, id)?.lineup)?.map(p => p.id)
}

// ページ page を指す行き先 to の、そのページが今在る所
function placeOfPage(to: StagePlace, page: string, from: Library): StagePlace | typeof GONE {
  const at = openablePageRow(from, page)?.outermost
  if (at === undefined) return GONE
  const ids = to.ids ? { ids: to.ids } : {}
  return at.kind === "page" ? { page, ...ids } : { book: at.id, page, ...ids }
}

// 郵便 m の行き先を開くときの場所: 今の場所（mailPlace）。今は無ければ、郵便が言う場所のまま。行き先の無い郵便なら undefined
export function placeNow(m: Mail, from: Library & { records: Records }): MailPlace | undefined {
  const place = mailPlace(m, from)
  return place === GONE ? m.to : (place ?? undefined)
}

// 今の場所 place のステージエントリを開くときの、開く物（中のページは、開いたあとに開く）
export function openToOf(place: StagePlace, { folders }: Pick<Library, "folders">): OpenTo {
  if (!("book" in place)) return { to: "page", page: place.page }
  return folders[place.book]?.folderRole === "binder"
    ? { to: "binder", binder: place.book }
    : { to: "book", book: place.book }
}
