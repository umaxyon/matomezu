// ステージが開いているバインダ（ブックの中のバインダ・ブックの外のバインダ・バインダを指す参照エントリ）のページ並びと、今見せているページ

import { findBinder, findReference, NO_BINDER, pagesIn } from "../../../core/book"
import type { AnyEntryRef } from "../../../core/folders"
import { outermostOf, outsideBinderIn } from "../../../core/folders-tree"
import type { LibraryAndBooks } from "../../../core/library"
import { referencePage, targetInSight, UNSEEN } from "../../../core/references"
import type { BinderEntry, Page } from "../../../core/schema/book"
import {
  binderOf,
  NO_REFERENCE,
  NOTHING_OPENED,
  type Opened,
  openedBook,
  openedReference,
  shownPageId,
} from "../../../core/stage"
import { entriesIn } from "../utils/entries-in"

export type OpenedBinder =
  | {
      readonly kind: "binder"
      readonly outermost: string
      readonly binder: BinderEntry
      readonly pageType: string
      readonly pages: readonly Page[]
      readonly current: string
    }
  | {
      readonly kind: "reference"
      readonly reference: string
      readonly outermost: string
      readonly pageType: string
      readonly lineup: readonly AnyEntryRef[]
      readonly current: string
    }

// 書庫 from とステージの開いている物 opened から、開いているバインダの情報（バインダでなければ null）
export function openedBinderIn(from: LibraryAndBooks, opened: Opened | typeof NOTHING_OPENED): OpenedBinder | null {
  if (opened === NOTHING_OPENED) return null
  const ref = openedReference(opened)
  if (ref !== NO_REFERENCE) {
    const book = from.books[ref.outermost.id]
    const entry = book ? findReference(book, ref.reference) : undefined
    const to = entry ? targetInSight(from, entry) : UNSEEN
    if (!entry || to === UNSEEN || to.kind !== "binder") return null
    const at = outermostOf(from, to.binder.id)
    if (typeof at === "string") return null
    return {
      kind: "reference",
      reference: ref.reference,
      outermost: at.id,
      pageType: to.binder.pageType,
      lineup: entriesIn(from.folders, to.binder.id),
      current: referencePage(from, entry, ref.chosen),
    }
  }
  if (opened.outermost.kind === "binder") {
    const outside = outsideBinderIn(from, opened.outermost.id)
    if (!outside) return null
    return {
      kind: "binder",
      outermost: outside.id,
      binder: outside,
      pageType: outside.pageType,
      pages: outside.lineup,
      current: shownPageId(opened),
    }
  }
  const book = openedBook(from.books, opened)
  if (!book) return null
  const binderId = binderOf(book, opened)
  if (binderId === NO_BINDER) return null
  const binder = findBinder(book, binderId)
  if (binder === NO_BINDER) return null
  return {
    kind: "binder",
    outermost: book.id,
    binder,
    pageType: binder.pageType,
    pages: pagesIn(book, binder.id),
    current: shownPageId(opened),
  }
}

// 開いているバインダ opened のページの id の並び
export const binderPageIds = (opened: OpenedBinder): readonly string[] =>
  opened.kind === "reference" ? opened.lineup.map(p => p.id) : opened.pages.map(p => p.id)

// 並び pageIds の中で、current から向き dir（1 で次、-1 で前）へ 1 枚移る先のページの id（端にいる・見つからなければ null）
export function adjacentPageId(pageIds: readonly string[], current: string, dir: 1 | -1): string | null {
  const index = pageIds.indexOf(current)
  if (index < 0) return null
  return pageIds[index + dir] ?? null
}
