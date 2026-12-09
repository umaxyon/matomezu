// フォローステップがバックヤードの中に行う事（core/def/follow-step.ts の BackyardFollow）を、書庫の変わりとアノテーションの変わりにする所
import type { Annotation, Annotations } from "../annotation"
import type { BookAnnotationsOf } from "../book-annotation"
import type { BackyardFollow } from "../def/follow-step"
import { backyardBookOf, removedEntry, rowsWithin } from "../entries"
import { backyardIdOf, type Library, type TableChanges, type WorkKey } from "../folders"
import { recordsOf } from "../folders-books"
import { noChanges, rowChanges } from "../folders-changes"
import type { Book } from "../schema/book"

// 当てた結果: 書庫の変わり changes（無ければ無い）と、アノテーションが変わったページの id → 新しい並び（消したなら空）と、
// ブックのアノテーションを消したブックの id → 空の並び。当てるブックの行を持っていなければ、その id の並び needs（常駐が、そのブックの行を足して行い直す）
export type BackyardFollowed =
  | { ok: true; changes?: TableChanges; annotations: Annotations; bookAnnotations: Annotations }
  | { ok: false; needs: readonly string[] }

// 書庫 library とアノテーション annotations（ブックのアノテーションは bookAnnotations）に、バックヤードの中に行う事 does を順に当てる。
// バックヤードの行かブックが無い物は、何もしない（make はブックが在る物を）。purge と clear-annotations は、ブックそれ自身のアノテーションも消す
export function followedInBackyard(
  library: Library,
  annotations: Annotations,
  does: readonly BackyardFollow[],
  bookAnnotations: BookAnnotationsOf = () => [],
): BackyardFollowed {
  let now = library
  const changed: Record<string, readonly Annotation[]> = {}
  const books: Record<string, readonly Annotation[]> = {}
  const needs: string[] = []
  const clear = (pages: readonly string[]) => {
    for (const p of pages) if ((annotations[p]?.length ?? 0) > 0 && changed[p] === undefined) changed[p] = []
  }
  for (const d of does) {
    const book = backyardBookOf(now, d.backyard, d.key)
    if (d.does === "make") {
      if (book === undefined) now = withMade(now, d.backyard, d.key, d.book)
      continue
    }
    if (book === undefined) continue
    if (!(book in now.folders)) {
      needs.push(book)
      continue
    }
    if (d.does === "retitle") {
      const row = now.folders[book]
      if (row?.folderRole === "book" && row.title !== d.title)
        now = { ...now, folders: { ...now.folders, [book]: { ...row, title: d.title } } }
      continue
    }
    clear(rowsWithin(now.folders, book).pages)
    if (bookAnnotations(book).length > 0) books[book] = []
    if (d.does === "clear-annotations") continue
    const next = removedEntry(now, book)
    if (typeof next !== "string") now = next
  }
  if (needs.length > 0) return { ok: false, needs: [...new Set(needs)] }
  const changes = now === library ? undefined : rowChanges(library, now)
  return {
    ok: true,
    ...(changes && !noChanges(changes) ? { changes } : {}),
    annotations: changed,
    bookAnnotations: books,
  }
}

// 書庫 library の、バックヤード backyard（行が無ければ library のまま）の並びの末尾に、workKey key で、まだどこにも無いブック book を置いた書庫
// （ブックかその中の物の id がもう表に在れば library のまま）
function withMade(library: Library, backyard: string, key: WorkKey, book: Book): Library {
  const row = library.folders[backyardIdOf(backyard)]
  if (row?.folderRole !== "backyard") return library
  const rows = recordsOf(book)
  if (rows.folders.some(f => f.id in library.folders) || rows.pages.some(p => p.id in library.pages)) return library
  return {
    pages: { ...library.pages, ...Object.fromEntries(rows.pages.map(p => [p.id, p])) },
    folders: {
      ...library.folders,
      ...Object.fromEntries(rows.folders.map(f => [f.id, f])),
      [row.id]: { ...row, lineup: [...row.lineup, { kind: "book", id: book.id, workKey: key }] },
    },
  }
}
