// ブック book の、区分ごとのノートのページの id（窓にブックが無い・ページが無い区分は持たない）
import { useMemo } from "react"
import { NO_BOOK, pagesOf } from "../../../../plugin-api"
import { useBookById } from "../../../../plugin-api/ui"
import { type NoteKind, noteKindOf } from "../note"

export function useNotePages(book: string): Partial<Record<NoteKind, string>> {
  const shown = useBookById(book)
  return useMemo(() => {
    if (shown === NO_BOOK) return {}
    const found: Partial<Record<NoteKind, string>> = {}
    for (const page of pagesOf(shown)) {
      const kind = noteKindOf(page as { type?: unknown; which?: unknown })
      if (kind && found[kind] === undefined) found[kind] = page.id
    }
    return found
  }, [shown])
}
