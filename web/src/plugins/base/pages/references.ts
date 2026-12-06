// 参照エントリのアクション: ブックの並びに、ほかの所のページ（バインダの外の物）かバインダを見るだけで置く・動かす・消す。
// 指す先が書庫に在り、ゴミ箱に無く、このブックの中に無く、同じ先を指す参照エントリがこのブックに無いかは、土台が書庫を読んで確かめる（core/references.ts）
import { z } from "zod"
import { findReference, lineupOf } from "../../../core/book"
import { REFERENCE_OF } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import { addReference, moveEntry, removeReference } from "../utils/lineup"

// 参照エントリの id を受ける引数
export const REFERENCE = idRef(z.string().min(1))

export const REFERENCE_ADD = kit.defineAction({
  id: "reference-add",
  attach: { books: true },
  aiDescription:
    "Put a reference in the book's lineup: of is what it shows, a page (kind page: a page that is not in a binder) or a binder (kind binder), in another book or not in a book; index is the position in the lineup (the end without it). A reference only shows what it points to, as it is drawn there: nothing on it can be changed from this book (change it where it is: read_page with of.id). It has no title, settings or contents of its own. It stays while what it points to is in the library (shown as missing while that is in the trash); it goes by itself when that is deleted for good, moved into this book, or (a page) moved into a binder. Returns the reference's id as reference. Refused for something that is not in the library, is in the trash, cannot be read, is in this book or is kept in a backyard (such as a worker book), for a page in a binder (refer to the binder), for a book kept in a backyard, and for a second reference to the same thing.",
  title: "Add reference",
  target: "book",
  args: z.strictObject({
    of: REFERENCE_OF,
    index: z.number().int().min(0).optional(),
  }),
  permissionScope: "book",
  run: (book, args, ctx) => {
    if (args.index !== undefined && args.index > lineupOf(book).length)
      return { declined: `index: past the end (at most ${lineupOf(book).length})` } as Declined
    const done = addReference(book, args.of, ctx.newId, args.index)
    return { next: done.book, result: { reference: done.reference } }
  },
})

export const REFERENCE_REMOVE = kit.defineAction({
  id: "reference-remove",
  attach: { books: true },
  aiDescription:
    "Remove a reference from the book's lineup: reference is its id. What it points to does not change. Returns nothing. Refused for a reference not in the book.",
  title: "Remove reference",
  target: "book",
  args: z.strictObject({ reference: REFERENCE }),
  permissionScope: "book",
  run: (book, args) => {
    if (!findReference(book, args.reference))
      return { declined: `reference: there is no reference ${idInText(args.reference)} in this book` } as Declined
    return { next: removeReference(book, args.reference), result: {} }
  },
})

export const REFERENCE_MOVE = kit.defineAction({
  id: "reference-move",
  attach: { books: true },
  aiDescription:
    "Move a reference to index among the entries of the book's lineup counted without it (the end without index), which reorders the page tabs. Returns nothing. Refused for a reference not in the book, an index past the end, or when the reference would stay where it is.",
  title: "Move reference",
  target: "book",
  args: z.strictObject({ reference: REFERENCE, index: z.number().int().min(0).optional() }),
  permissionScope: "book",
  run: (book, args) => {
    const ids = lineupOf(book).map(e => e.id)
    const from = ids.indexOf(args.reference)
    const to = args.index ?? ids.length - 1
    if (!findReference(book, args.reference) || to > ids.length - 1 || to === from)
      return {
        declined: !findReference(book, args.reference)
          ? `reference: there is no reference ${idInText(args.reference)} in this book`
          : to > ids.length - 1
            ? `index: past the end (at most ${ids.length - 1})`
            : `index: reference ${idInText(args.reference)} is at ${to} already`,
      } as Declined
    return { next: moveEntry(book, args.reference, to), result: {} }
  },
})
