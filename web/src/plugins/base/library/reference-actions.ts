// 書庫から参照エントリを置く・消す: 書庫の画面のコマンドが行う（書庫の画面のコマンドは、ブックが対象のアクションを行えない）。置く・消す中身は、ブックが対象の
// reference-add・reference-remove と同じ（core/book.ts）。置けるか（指す先が描ける・同じ先を指す物がまだ無い）は referenceCheck で確かめる（土台の perform も、新しく置いた物が描けるかを確かめ直す）
import { z } from "zod"
import { findReference, lineupOf, shownLineupOf, withHiddenPagesBack } from "../../../core/book"
import { REFERENCE_OF } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { CREATES_NOTHING, type LibraryTargets } from "../../../core/def/permission-scope"
import { bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { type NotReferable, REFERABLE, referenceCheck } from "../../../core/references"
import { kit } from "../kit"
import { REFERENCE } from "../pages/references"
import { addReference, removeReference } from "../utils/lineup"
import { declined } from "../utils/refusal"
import { withBook } from "../utils/with-book"

// 置いたブック book だけを、ブック自身として変える（許可スコープの "book" と同じ所）
const bookItself = (args: { book: string }): LibraryTargets => ({
  books: [{ book: args.book, where: {} }],
  creates: CREATES_NOTHING,
})

// ブック book に of を指す参照エントリを置けない訳 why（referenceCheck の答え）の断り
function notReferableDeclined(why: NotReferable, book: string, of: { kind: string; id: string }): Declined {
  const b = idInText(book)
  const o = idInText(of.id)
  switch (why) {
    case "not-book":
      return declined(`book: ${b} is not a book`)
    case "book-out-of-sight":
      return declined(`book: ${b} is in the trash or in the folder of unreadable entries`)
    case "book-in-backyard":
      return declined(`book: ${b} is in a backyard, where references are not put`)
    case "referred-already":
      return declined(`of: book ${b} has a reference to ${o} already`)
    case "no-target":
      return declined(`of: there is no ${of.kind} ${o} in the library`)
    case "target-out-of-sight":
      return declined(`of: ${o} is in the trash or in the folder of unreadable entries`)
    case "target-in-backyard":
      return declined(`of: ${o} is in a backyard, which references do not point into`)
    case "page-in-binder":
      return declined(`of: page ${o} is in a binder (refer to the binder instead)`)
    case "inside-book":
      return declined(`of: ${o} is in book ${b} itself`)
    case "target-unread":
      return declined(`of: ${o} cannot be read`)
  }
}

export const LIBRARY_REFERENCE_ADD = kit.defineAction({
  id: "library-reference-add",
  aiDescription:
    "The same as reference-add, done from the library: book is the book to put the reference in. Returns the reference's id as reference. Refused for what reference-add refuses, and for a book in the trash.",
  title: "Add reference",
  target: "library",
  args: z.strictObject({
    book: idRef(z.string().min(1)),
    of: REFERENCE_OF,
    index: z.number().int().min(0).optional(),
  }),
  permissionScope: bookItself,
  run: (library, args, ctx) => {
    const book = bookOf(library, args.book)
    if (!book) return declined(`book: there is no book ${idInText(args.book)} that can be read`)
    const why = referenceCheck(library, args.book, args.of)
    if (why !== REFERABLE) return notReferableDeclined(why, args.book, args.of)
    // 位置は、ブックが対象の reference-add と同じく、見せる並び（隠しページを除く）で数える
    const shown = shownLineupOf(book)
    if (args.index !== undefined && args.index > lineupOf(shown).length)
      return declined(`index: past the end (at most ${lineupOf(shown).length})`)
    const done = addReference(shown, args.of, ctx.newId, args.index)
    return { next: withBook(library, withHiddenPagesBack(book, done.book)), result: { reference: done.reference } }
  },
})

export const LIBRARY_REFERENCE_REMOVE = kit.defineAction({
  id: "library-reference-remove",
  aiDescription:
    "The same as reference-remove, done from the library: book is the book that has the reference. Returns nothing. Refused for a reference not in the book.",
  title: "Remove reference",
  target: "library",
  args: z.strictObject({ book: idRef(z.string().min(1)), reference: REFERENCE }),
  permissionScope: bookItself,
  run: (library, args) => {
    const book = bookOf(library, args.book)
    if (!book || !findReference(book, args.reference))
      return declined(
        !book
          ? `book: there is no book ${idInText(args.book)} that can be read`
          : `reference: there is no reference ${idInText(args.reference)} in book ${idInText(args.book)}`,
      )
    return { next: withBook(library, removeReference(book, args.reference)), result: {} }
  },
})
